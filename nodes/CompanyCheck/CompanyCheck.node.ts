import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { PRODUCT_NAME } from '../../config';
import { properties } from './description';
import { CREDENTIAL_NAME, checkCompanies, type ErrorFactory, getAccount } from './logic';

export class CompanyCheck implements INodeType {
	description: INodeTypeDescription = {
		displayName: PRODUCT_NAME,
		name: 'companyCheck',
		icon: {
			light: 'file:../../icons/companyCheck.svg',
			dark: 'file:../../icons/companyCheck.dark.svg',
		},
		group: ['transform'],
		version: [1],
		subtitle: '={{$parameter["operation"] === "getAccount" ? "Get account" : "Check companies"}}',
		description: 'Check Czech companies in ARES and the VAT register',
		defaults: {
			name: PRODUCT_NAME,
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: CREDENTIAL_NAME, required: true }],
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const node = this.getNode();
		const errors: ErrorFactory = {
			api: (problem, itemIndex) =>
				new NodeApiError(node, problem.body, {
					message: problem.message,
					description: problem.description,
					httpCode: problem.httpCode,
					failure: problem.failure,
					itemIndex,
				}),
			input: (message, itemIndex) => new NodeOperationError(node, message, { itemIndex }),
		};
		const operation = this.getNodeParameter('operation', 0) as string;
		if (operation === 'getAccount') return [await getAccount(this, errors)];
		return [await checkCompanies(this, errors)];
	}
}
