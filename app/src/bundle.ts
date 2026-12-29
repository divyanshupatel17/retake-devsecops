// What must never reach a browser. Used by the image build, CI and the live check.
const ALLOWED_HOSTS = new Set(['react.dev', 'www.w3.org']);  // strings inside React

// The app only uses relative paths, so any absolute address is an error.
export function badAddresses(source: string): string[] {
  const urls = source.match(/(?:https?|wss?):\/\/[a-zA-Z0-9.\-[\]:]+/g) ?? [];
  return [...new Set(urls)].filter((url) => {
    const host = url.replace(/^\w+:\/\//, '').replace(/:\d+$/, '');
    return !ALLOWED_HOSTS.has(host);
  });
}

const SECRETS: [string, RegExp][] = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['provider key', /\b(?:sk-[A-Za-z0-9_-]{16,}|sk_(?:live|test)_\w{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|gh[pousr]_\w{30,})/],
  ['database address', /\bpostgres(?:ql)?:\/\/|\bredis:\/\//],
  ['service role token', /service_role/],
  ['template prompt', /PROMPT-CONFIDENTIAL/],
];

export function problems(source: string): string[] {
  return [
    ...badAddresses(source).map((url) => `absolute address ${url}`),
    ...SECRETS.filter(([, pattern]) => pattern.test(source)).map(([name]) => name),
  ];
}
