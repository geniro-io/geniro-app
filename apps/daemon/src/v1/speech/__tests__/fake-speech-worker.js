// A stand-in for the speech child: the same IPC envelope, no model. The first
// word of a request chooses what it does: `slow` answers only once cancelled,
// `crash` exits, `wait` reports a progress and answers once the `release` op
// comes, reporting an earlier progress when the `step-back` op does, `silence`
// hears nothing, `fail` refuses; anything else answers with what it was sent.
let cancelSlow = null;
let release = null;
let stepBack = null;

function reply(id, result) {
  process.send({ id, ok: true, result });
}

process.on('message', ({ id, op, ...request }) => {
  if (op === 'load') {
    reply(id, null);
    return;
  }
  if (op === 'step-back') {
    stepBack?.();
    reply(id, null);
    return;
  }
  if (op === 'release') {
    release?.();
    release = null;
    reply(id, null);
    return;
  }
  if (op === 'cancel') {
    cancelSlow?.();
    cancelSlow = null;
    reply(id, null);
    return;
  }
  const [first] = request.words;
  console.log(...request.words);
  console.error(...request.words);
  if (first === 'slow') {
    cancelSlow = () => process.send({ id, ok: false, error: 'run aborted' });
    process.send({ slowStarted: true });
    return;
  }
  if (first === 'crash') {
    process.exit(3);
  }
  if (first === 'silence') {
    reply(id, { outcome: 'no-speech', text: '', language: null, missed: false });
    return;
  }
  if (first === 'fail') {
    process.send({ id, ok: false, error: 'out of memory' });
    return;
  }
  if (op === 'partial') {
    reply(id, { settled: request.words.join(' '), settledSamples: 8, tail: '', missed: true });
    return;
  }
  const answer = {
    outcome: 'text',
    text: JSON.stringify({
      bytes: request.pcm.byteLength,
      language: request.language,
      words: request.words,
      modelDir: request.modelDir,
    }),
    language: 'ru',
    missed: false,
  };
  if (first === 'wait') {
    const report = (seconds) =>
      process.send({ id, progress: { step: 'checking', seconds } });
    report(0.75);
    stepBack = () => report(0.5);
    release = () => reply(id, answer);
    return;
  }
  reply(id, answer);
});

process.on('disconnect', () => process.exit(0));
