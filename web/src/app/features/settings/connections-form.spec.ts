import {
  CONFIRMATION_TEXT,
  CamsForm,
  KiteForm,
  NO_PORTFOLIO,
  suggestId,
  validateCamsForm,
  validateKiteForm,
} from './connections-form';

const KITE: KiteForm = {
  account: 'a1',
  label: ' Sample ',
  apiKey: ' samplekey1 ',
  apiSecret: ' sampleSecret ',
};
const CAMS: CamsForm = {
  investor: 'a1',
  label: 'Sample',
  email: 'sample@example.com',
  pan: ' abcde1234f ',
  pdfPassword: 'sample Pdf',
  gmailEmail: '',
  gmailAppPassword: 'abcd efgh\u00a0ijkl mnop',
  portfolio: NO_PORTFOLIO,
  confirmationText: CONFIRMATION_TEXT,
};

describe('suggestId', () => {
  it('offers the older ids first, then the next free one', () => {
    const older = [{ id: 'x1' }, { id: 'x2' }];
    expect(suggestId([], older)).toBe('x1');
    expect(suggestId(['x1'], older)).toBe('x2');
    expect(suggestId(['a1', 'a3'], [])).toBe('a2');
  });
});

describe('validateKiteForm', () => {
  it('trims the values', () => {
    expect(validateKiteForm(KITE, null).value).toEqual({
      p_id: undefined,
      p_account: 'a1',
      p_label: 'Sample',
      p_api_key: 'samplekey1',
      p_api_secret: 'sampleSecret',
    });
  });

  it('keeps the saved secret unless the API key changes', () => {
    const form = { ...KITE, apiSecret: '' };
    const kept = validateKiteForm(form, { id: 'row', api_key: 'samplekey1' });
    expect(kept.value).toMatchObject({ p_id: 'row', p_api_secret: undefined });
    expect(validateKiteForm(form, { id: 'row', api_key: 'old' }).errors.apiSecret).toBeTruthy();
    expect(validateKiteForm(form, null).errors.apiSecret).toBeTruthy();
  });

  it('explains each invalid field', () => {
    const { errors, value } = validateKiteForm(
      { account: 'a 1', label: ' ', apiKey: 'no-dash', apiSecret: 'a\tb' },
      null,
    );
    expect(value).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(['account', 'apiKey', 'apiSecret', 'label']);
  });
});

describe('validateCamsForm', () => {
  it('normalizes the PAN and the app password, and keeps spaces in the PDF password', () => {
    expect(validateCamsForm({ ...CAMS, portfolio: 'p1' }, null).value).toEqual({
      p_id: undefined,
      p_investor: 'a1',
      p_label: 'Sample',
      p_email: 'sample@example.com',
      p_gmail_email: undefined,
      p_portfolio: 'p1',
      p_confirmation_text: CONFIRMATION_TEXT,
      p_pan: 'ABCDE1234F',
      p_pdf_password: 'sample Pdf',
      p_gmail_app_password: 'abcdefghijklmnop',
    });
  });

  it('needs the passwords only for a new investor', () => {
    const form = { ...CAMS, pan: '', pdfPassword: '', gmailAppPassword: '' };
    expect(Object.keys(validateCamsForm(form, null).errors).sort()).toEqual([
      'gmailAppPassword',
      'pdfPassword',
    ]);
    expect(validateCamsForm(form, 'row').value).toMatchObject({
      p_id: 'row',
      p_portfolio: undefined,
      p_pan: undefined,
      p_pdf_password: undefined,
      p_gmail_app_password: undefined,
    });
  });

  it('explains each invalid field', () => {
    const { errors } = validateCamsForm(
      {
        ...CAMS,
        investor: '',
        label: '',
        email: 'sample',
        pan: 'ABC',
        pdfPassword: 'a\u00a0b',
        gmailEmail: 'x@',
        confirmationText: 'Sent to {email}',
      },
      null,
    );
    expect(Object.keys(errors).sort()).toEqual([
      'confirmationText',
      'email',
      'gmailEmail',
      'investor',
      'label',
      'pan',
      'pdfPassword',
    ]);
  });
});
