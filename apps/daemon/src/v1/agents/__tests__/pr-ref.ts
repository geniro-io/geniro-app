export const prRef = (number: number, seq: number) => ({
  owner: 'acme',
  repo: 'platform',
  number,
  url: `https://github.com/acme/platform/pull/${number}`,
  seq,
});
