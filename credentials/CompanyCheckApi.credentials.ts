import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';
import { ACCOUNT_PATH, DOCS_PATH, BASE_URL, PRODUCT_NAME } from '../config';

export class CompanyCheckApi implements ICredentialType {
	name = 'companyCheckApi';

	displayName = `${PRODUCT_NAME} API`;

	icon: Icon = {
		light: 'file:../icons/companyCheck.svg',
		dark: 'file:../icons/companyCheck.dark.svg',
	};

	documentationUrl = `${BASE_URL}${DOCS_PATH}`;

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'The key from your account page, starting with chk_. It is shown only once, when you create it.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: BASE_URL,
			required: true,
			description: 'Change only to test against another deployment',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// Reading the balance costs no credits.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "")}}',
			url: ACCOUNT_PATH,
			method: 'GET',
		},
	};
}
