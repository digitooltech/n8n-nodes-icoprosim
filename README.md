# n8n-nodes-icoprosim

An [n8n](https://n8n.io) community node for [IČO, prosím](https://icoprosim.cz): checks Czech companies in two public registers, ARES (the company register) and the VAT register of the Czech Ministry of Finance. For every company you get a verdict, its name and its VAT status (including unreliable VAT payers); the full result adds legal form, registered address, whether it is active and the bank accounts it published.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Output](#output) · [Errors](#errors) · [Example workflow](#example-workflow) · [Resources](#resources)

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) and install `n8n-nodes-icoprosim`.

## Credentials

The node needs an API key.

1. Sign in at [icoprosim.cz](https://icoprosim.cz/en/sign-in) with your e-mail address.
2. On the account page, create an API key (it starts with `chk_` and is shown only once) and buy credits on the [pricing page](https://icoprosim.cz/en/pricing).
3. In n8n, create an **IČO, prosím API** credential and paste the key. Leave **Base URL** as it is.

n8n tests the credential by reading your credit balance, which costs nothing.

## Operations

### Check Companies

Checks up to 100 companies per API call; longer lists are split into calls of 100 automatically. Each checked row costs one credit. Invalid rows and rows that no register answered are free.

Two ways to give the companies:

- **List of Companies**: one company per line, as an IČO (8 digits) or a DIČ (`CZ` and 8 to 10 digits), optionally followed by a bank account. Example:

  ```text
  00006947
  CZ45274649 71504011/0100
  ```

  An expression may also return a list of texts, or of objects such as `{"dic": "CZ45274649", "account": "71504011/0100"}`. Every company becomes its own output item.

- **One Company per Item**: each input item holds one company, for example a row from Google Sheets. Map **Company ID or VAT Number** (default `{{ $json.ico }}`) and, optionally, **Bank Account**.

A bank account is checked against the accounts the company published in the VAT register.

### Get Account

Returns the remaining credits (`creditsRemaining`). Costs nothing.

## Output

One item per company. With **Simplify** on (the default):

| Field | Meaning |
| --- | --- |
| `input` | The company as sent. |
| `verdict` | `ok`, `warning`, `problem` or `unknown`. `ok` means the registers raised nothing at the time of the check; it is not a legal assurance. |
| `flags` | The findings, for example `unreliable_payer`, `account_not_published`, `company_ceased`, `not_found`, `invalid_ico`, `source_unavailable`. |
| `fullyChecked` | `false` when a register did not answer (`source_unavailable`). Run the row again later. |
| `ico`, `dic` | The IČO with 8 digits and the DIČ that was checked. |
| `companyName` | The company name in ARES. |
| `vatStatus` | `registered`, `unreliable`, `unreliable_person`, `not_registered` or `unknown`. |
| `accountPublished` | For a bank account you sent: `yes`, `no` or `unknown`. |
| `creditsRemaining` | Your balance after the call. |

Turn **Simplify** off to get the full API result, including legal form, address, company status, published accounts and the time of the check. The fields are described in the [API docs](https://icoprosim.cz/en/docs/api/check).

## Errors

| Situation | What the node does |
| --- | --- |
| Wrong or revoked API key (401) | Stops with "IČO, prosím rejected the API key". |
| Not enough credits (402) | Stops with "Not enough credits". Nothing was charged for that call. |
| Too many requests (429) | Stops with "Too many requests" and the number of seconds to wait. |
| A register did not answer | Not an error: the row comes back with `verdict: "unknown"`, the flag `source_unavailable` and `fullyChecked: false`. |
| An invalid IČO or DIČ | Not an error: the row comes back with `verdict: "problem"` and a flag such as `invalid_ico`. Free. |

With **Settings > On Error** set to continue, a failed call returns one item per company with `error`, `errorDescription`, `errorCode` and `httpCode` instead of stopping, and the results of earlier calls are kept.

## Example workflow

1. **Manual Trigger**.
2. **IČO, prosím** > Check Companies, Input: List of Companies, Companies: `00006947` and `45274649` on two lines.
3. **If**: `{{ $json.verdict }}` is not equal to `ok`, then send the row to Slack or e-mail for review.

For a sheet: **Google Sheets** (Get Rows) > **IČO, prosím** (One Company per Item, Company ID or VAT Number `{{ $json.ICO }}`) > **Google Sheets** (Update Row).

## Compatibility

Built with `@n8n/node-cli` 1.6 and tested in n8n 2.50 (self-hosted).

## Resources

- [API documentation](https://icoprosim.cz/en/docs)
- [Integrations](https://icoprosim.cz/en/integrations)
- Support: support@icoprosim.cz

## License

[MIT](LICENSE.md)
