import type {
	Failure,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	INodeExecutionData,
	IPairedItemData,
	JsonObject,
} from 'n8n-workflow';
import {
	ACCOUNT_PATH,
	CHECK_PATH,
	MAX_SUBJECTS_PER_CALL,
	MAX_SUBJECT_LENGTH,
	PRODUCT_NAME,
} from '../../config';

// Only types come from n8n-workflow here, so the tests can run this file without n8n installed.
// The node file passes in the real error classes.

export const CREDENTIAL_NAME = 'companyCheckApi';

const SUBJECT_FIELDS = ['ico', 'dic', 'account'] as const;

export type SubjectObject = Partial<Record<(typeof SUBJECT_FIELDS)[number], string>>;
export type Subject = string | SubjectObject;

export interface ApiProblem {
	message: string;
	description: string;
	httpCode?: string;
	code?: string;
	retryAfterSeconds?: number;
	failure?: Failure;
	body: JsonObject;
}

export interface ErrorFactory {
	api(problem: ApiProblem, itemIndex: number): Error;
	input(message: string, itemIndex: number): Error;
}

interface FullResponse {
	statusCode: number;
	headers?: Record<string, unknown>;
	body: unknown;
}

type CallOutcome = { ok: true; body: IDataObject } | { ok: false; problem: ApiProblem };

interface CheckResult {
	input: string;
	kind: 'company' | 'invalid';
	ico: string | null;
	dic: string | null;
	company: {
		name: string;
		legalForm: { code: string; name: string | null };
		address: string;
		status: string;
	} | null;
	vat: { status: string; publishedAccounts: Array<{ display: string }> } | null;
	account: { published: string } | null;
	flags: string[];
	verdict: string;
	checkedAt: string;
}

interface CheckResponse {
	results: CheckResult[];
	credits: { used: number; remaining: number };
}

const isObject = (value: unknown): value is IDataObject =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

export function chunk<T>(list: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
	return out;
}

function toText(value: unknown, label: string): string {
	if (value == null) return '';
	if (typeof value === 'number') value = String(value);
	if (typeof value !== 'string') throw new Error(`${label} must be text`);
	const text = value.trim();
	if (text.length > MAX_SUBJECT_LENGTH) {
		throw new Error(
			`${label} is longer than ${MAX_SUBJECT_LENGTH} characters: "${text.slice(0, 40)}..."`,
		);
	}
	return text;
}

// Empty fields are left out; a subject with no field at all goes as "", which the API returns as a free invalid row.
function toSubjectObject(parts: Record<string, unknown>, label: string): Subject {
	const subject: SubjectObject = {};
	for (const field of SUBJECT_FIELDS) {
		const text = toText(parts[field], label);
		if (text) subject[field] = text;
	}
	return Object.keys(subject).length > 0 ? subject : '';
}

// One company per item: a value starting with "CZ" is a DIČ, anything else goes as an IČO.
export function subjectFromFields(identifier: unknown, account: unknown): Subject {
	const id = toText(identifier, "'Company ID or VAT Number'");
	const key = /^cz/i.test(id) ? 'dic' : 'ico';
	return toSubjectObject({ [key]: id, account }, "'Bank Account'");
}

export function parseSubjectList(raw: unknown): Subject[] {
	if (typeof raw === 'string') {
		const text = raw.trim();
		if (text.startsWith('[')) {
			let parsed: unknown = undefined;
			try {
				parsed = JSON.parse(text);
			} catch {
				// Reported below.
			}
			if (!Array.isArray(parsed))
				throw new Error('The companies look like a JSON list but are not valid JSON');
			return parseSubjectList(parsed);
		}
		return text
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => line !== '')
			.map((line) => toText(line, 'A company'));
	}
	if (!Array.isArray(raw))
		throw new Error('Companies must be a list or text with one company per line');
	return raw.map((element) =>
		isObject(element) ? toSubjectObject(element, 'A company') : toText(element, 'A company'),
	);
}

export function batchSizeOf(all: IDataObject): number {
	const size = Math.floor(Number(all.batchSize ?? MAX_SUBJECTS_PER_CALL));
	if (!Number.isFinite(size)) return MAX_SUBJECTS_PER_CALL;
	return Math.min(Math.max(size, 1), MAX_SUBJECTS_PER_CALL);
}

function retryAfterSeconds(headers: Record<string, unknown> | undefined): number | undefined {
	const raw = headers?.['retry-after'];
	const seconds = Number.parseInt(String(Array.isArray(raw) ? raw[0] : raw), 10);
	return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

export function describeHttpProblem(response: FullResponse): ApiProblem {
	const { statusCode } = response;
	const body = isObject(response.body) ? (response.body as JsonObject) : {};
	const error = isObject(response.body) && isObject(response.body.error) ? response.body.error : {};
	const code = typeof error.code === 'string' ? error.code : undefined;
	const apiMessage = typeof error.message === 'string' ? error.message : '';
	const base = { httpCode: String(statusCode), code, body };

	if (statusCode === 401) {
		return {
			...base,
			message: `${PRODUCT_NAME} rejected the API key`,
			description:
				'Check the API key in the credential. A lost or revoked key cannot be shown again: create a new one on your account page.',
			failure: { cause: 'credential-invalid' },
		};
	}
	if (statusCode === 402) {
		return {
			...base,
			message: 'Not enough credits',
			description:
				`${apiMessage} Nothing was charged for this request. Buy credits, send fewer companies per request, or wait for your other running checks to end.`.trim(),
		};
	}
	if (statusCode === 429) {
		const seconds = retryAfterSeconds(response.headers);
		return {
			...base,
			message: 'Too many requests',
			description: `The limits are 120 calls a minute per key, 300 per account, and 20 checks of one account at a time. Wait ${
				seconds === undefined ? 'a minute' : `${seconds} seconds`
			}, then run again.`,
			retryAfterSeconds: seconds,
			failure:
				seconds === undefined
					? { cause: 'rate-limited' }
					: { cause: 'rate-limited', retryAfterMs: seconds * 1000 },
		};
	}
	if (statusCode === 400) {
		return {
			...base,
			message: `${PRODUCT_NAME} refused the request`,
			description: apiMessage || 'The request did not match the API format.',
		};
	}
	if (statusCode >= 500) {
		return {
			...base,
			message: `${PRODUCT_NAME} could not answer (HTTP ${statusCode})`,
			description:
				code === 'internal'
					? 'Nothing was charged. Try again later.'
					: 'Try again later. If the request may have reached the service, check the balance with Get Account before running again.',
			failure: { cause: 'temporarily-unavailable' },
		};
	}
	return {
		...base,
		message: `Unexpected response from ${PRODUCT_NAME} (HTTP ${statusCode})`,
		description: 'Check the Base URL in the credential.',
	};
}

function networkProblem(error: unknown): ApiProblem {
	const detail = error instanceof Error ? error.message : String(error);
	return {
		message: `Could not reach ${PRODUCT_NAME}`,
		description: `${detail}. If the request timed out, it may still have been charged: check the balance with Get Account before running again.`,
		body: {},
	};
}

function unexpectedBody(): ApiProblem {
	return {
		message: `Unexpected response from ${PRODUCT_NAME}`,
		description:
			'The answer did not have the expected shape. Check the Base URL in the credential.',
		body: {},
	};
}

async function callApi(
	ctx: IExecuteFunctions,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
): Promise<CallOutcome> {
	const credentials = await ctx.getCredentials(CREDENTIAL_NAME);
	const baseUrl = String(credentials.baseUrl ?? '').replace(/\/+$/, '');
	const options: IHttpRequestOptions = {
		method,
		url: `${baseUrl}${path}`,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	if (body) options.body = body;

	let response: FullResponse;
	try {
		response = await ctx.helpers.httpRequestWithAuthentication.call(ctx, CREDENTIAL_NAME, options);
	} catch (error) {
		return { ok: false, problem: networkProblem(error) };
	}
	if (response.statusCode === 200 && isObject(response.body))
		return { ok: true, body: response.body };
	return { ok: false, problem: describeHttpProblem(response) };
}

function readCheckResponse(body: IDataObject, expected: number): CheckResponse | undefined {
	const { results, credits } = body;
	if (!Array.isArray(results) || results.length !== expected) return undefined;
	if (!results.every((r) => isObject(r) && Array.isArray(r.flags))) return undefined;
	if (
		!isObject(credits) ||
		typeof credits.used !== 'number' ||
		typeof credits.remaining !== 'number'
	) {
		return undefined;
	}
	return body as unknown as CheckResponse;
}

// A register that did not answer is not an error: the row comes back with the flag "source_unavailable".
export function simplifyResult(result: CheckResult, creditsRemaining: number): IDataObject {
	const { company, vat, account } = result;
	return {
		input: result.input,
		verdict: result.verdict,
		flags: result.flags,
		fullyChecked: !result.flags.includes('source_unavailable'),
		ico: result.ico,
		dic: result.dic,
		companyName: company?.name ?? null,
		vatStatus: vat?.status ?? null,
		accountPublished: account?.published ?? null,
		creditsRemaining,
	};
}

function withEarlierCharges(problem: ApiProblem, creditsUsed: number): ApiProblem {
	if (creditsUsed === 0) return problem;
	return {
		...problem,
		description: `${problem.description} Earlier requests in this run were already charged ${creditsUsed} credits, and their results are lost because the node stopped. To keep them, set Settings > On Error to continue.`,
	};
}

function readItem(ctx: IExecuteFunctions, itemIndex: number): Subject[] | { error: string } {
	try {
		const mode = ctx.getNodeParameter('inputMode', itemIndex, 'text') as string;
		if (mode === 'item') {
			return [
				subjectFromFields(
					ctx.getNodeParameter('identifier', itemIndex, ''),
					ctx.getNodeParameter('account', itemIndex, ''),
				),
			];
		}
		return parseSubjectList(ctx.getNodeParameter('subjects', itemIndex, ''));
	} catch (error) {
		return { error: error instanceof Error ? error.message : String(error) };
	}
}

interface QueuedSubject {
	subject: Subject;
	itemIndex: number;
}

const inputOf = (subject: Subject) =>
	typeof subject === 'string' ? subject : Object.values(subject).join(' ');

export async function checkCompanies(
	ctx: IExecuteFunctions,
	errors: ErrorFactory,
): Promise<INodeExecutionData[]> {
	const items = ctx.getInputData();
	const perItem: INodeExecutionData[][] = items.map(() => []);
	const queue: QueuedSubject[] = [];

	for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
		const read = readItem(ctx, itemIndex);
		if ('error' in read) {
			if (!ctx.continueOnFail()) throw errors.input(read.error, itemIndex);
			perItem[itemIndex].push({ json: { error: read.error }, pairedItem: { item: itemIndex } });
			continue;
		}
		for (const subject of read) queue.push({ subject, itemIndex });
	}

	const simplify = ctx.getNodeParameter('simplify', 0, true) as boolean;
	const batchSize = batchSizeOf(ctx.getNodeParameter('options', 0, {}) as IDataObject);
	let creditsUsed = 0;
	for (const batch of chunk(queue, batchSize)) {
		const outcome = await callApi(ctx, 'POST', CHECK_PATH, {
			subjects: batch.map((queued) => queued.subject),
		});
		const response = outcome.ok ? readCheckResponse(outcome.body, batch.length) : undefined;
		if (!response) {
			const problem = outcome.ok ? unexpectedBody() : outcome.problem;
			if (!ctx.continueOnFail())
				throw errors.api(withEarlierCharges(problem, creditsUsed), batch[0].itemIndex);
			for (const queued of batch) {
				perItem[queued.itemIndex].push({
					json: {
						input: inputOf(queued.subject),
						error: problem.message,
						errorDescription: problem.description,
						errorCode: problem.code ?? null,
						httpCode: problem.httpCode ?? null,
						retryAfterSeconds: problem.retryAfterSeconds ?? null,
					},
					pairedItem: { item: queued.itemIndex },
				});
			}
			continue;
		}
		creditsUsed += response.credits.used;
		const remaining = response.credits.remaining;
		batch.forEach((queued, i) => {
			const result = response.results[i];
			perItem[queued.itemIndex].push({
				json: simplify
					? simplifyResult(result, remaining)
					: { ...(result as unknown as IDataObject), creditsRemaining: remaining },
				pairedItem: { item: queued.itemIndex },
			});
		});
	}

	return perItem.flat();
}

export async function getAccount(
	ctx: IExecuteFunctions,
	errors: ErrorFactory,
): Promise<INodeExecutionData[]> {
	const items = ctx.getInputData();
	// One call for the whole run: the balance does not depend on the items.
	const pairedItem: IPairedItemData[] =
		items.length > 0 ? items.map((_, item) => ({ item })) : [{ item: 0 }];
	const outcome = await callApi(ctx, 'GET', ACCOUNT_PATH);
	const credits = outcome.ok ? outcome.body.credits : undefined;
	if (isObject(credits) && typeof credits.remaining === 'number') {
		return [{ json: { creditsRemaining: credits.remaining }, pairedItem }];
	}
	const problem = outcome.ok ? unexpectedBody() : outcome.problem;
	if (!ctx.continueOnFail()) throw errors.api(problem, 0);
	return [{ json: { error: problem.message, errorDescription: problem.description }, pairedItem }];
}
