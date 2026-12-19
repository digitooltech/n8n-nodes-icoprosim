import type { INodeProperties } from 'n8n-workflow';
import { MAX_SUBJECTS_PER_CALL, MAX_SUBJECT_LENGTH } from '../../config';

const showForCheck = { show: { operation: ['check'] } };

export const properties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Check Companies',
				value: 'check',
				description:
					'Check Czech companies in ARES and the VAT register: name, address, VAT status, unreliable payers and bank accounts',
				action: 'Check companies',
			},
			{
				name: 'Get Account',
				value: 'getAccount',
				description: 'Retrieve the credit balance of the account',
				action: 'Get account',
			},
		],
		default: 'check',
	},
	{
		displayName: 'Input',
		name: 'inputMode',
		type: 'options',
		noDataExpression: true,
		displayOptions: showForCheck,
		options: [
			{
				name: 'List of Companies',
				value: 'text',
				description: 'Type or map a list; every company becomes its own output item',
			},
			{
				name: 'One Company per Item',
				value: 'item',
				description: 'Each input item holds one company, for example a row of a sheet',
			},
		],
		default: 'text',
	},
	{
		displayName: 'Companies',
		name: 'subjects',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. 00006947',
		typeOptions: { rows: 5 },
		displayOptions: { show: { operation: ['check'], inputMode: ['text'] } },
		description: `One company per line: an IČO (8 digits) or a DIČ (CZ and 8 to 10 digits), optionally followed by a bank account to check against the accounts the company published, e.g. "CZ45274649 71504011/0100". An expression may also give a list of texts or of objects like {"dic": "CZ45274649", "account": "71504011/0100"}. At most ${MAX_SUBJECT_LENGTH} characters per company. The list is checked once for every input item.`,
	},
	{
		displayName: 'Company ID or VAT Number',
		name: 'identifier',
		type: 'string',
		required: true,
		default: '={{ $json.ico }}',
		placeholder: 'e.g. 00006947',
		displayOptions: { show: { operation: ['check'], inputMode: ['item'] } },
		description:
			'The IČO (8 digits) or the DIČ (CZ and 8 to 10 digits) of the company in this item',
	},
	{
		displayName: 'Bank Account',
		name: 'account',
		type: 'string',
		default: '',
		placeholder: 'e.g. 71504011/0100',
		displayOptions: { show: { operation: ['check'], inputMode: ['item'] } },
		description:
			'Optional. A Czech account (prefix-number/bank code) or a Czech IBAN, checked against the accounts the company published in the VAT register.',
	},
	{
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: true,
		displayOptions: showForCheck,
		description: 'Whether to return a simplified version of the response instead of the raw data',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: showForCheck,
		options: [
			{
				displayName: 'Companies per Request',
				name: 'batchSize',
				type: 'number',
				default: MAX_SUBJECTS_PER_CALL,
				typeOptions: { minValue: 1, maxValue: MAX_SUBJECTS_PER_CALL },
				description: `How many companies go into one API call, up to ${MAX_SUBJECTS_PER_CALL}. Each checked row costs one credit; invalid rows and rows no register answered are free.`,
			},
		],
	},
];
