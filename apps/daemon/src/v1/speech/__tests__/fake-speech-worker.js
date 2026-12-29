// A stand-in for the speech child: the same IPC envelope, no model. The first
// word of a request chooses what it does: `slow` answers only once cancelled,
// `deaf` does too but leaves the cancel itself unanswered, `crash` exits,
// `wait` reports a progress and answers once the `release` op comes, reporting
// an earlier progress when the `step-back` op does, `silence` hears nothing,
// `fail` refuses; anything else answers with what it was sent.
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
    // First, since the recording's answer may make the service stop this child.
    reply(id, null);
    release?.();
    release = null;
    return;
  }
  if (op === 'cancel') {
    const answers = cancelSlow?.();
    cancelSlow = null;
    if (answers !== false) {
      reply(id, null);
    }
    return;
  }
  const [first] = request.words;
  console.log(...request.words);
  console.error(...request.words);
  if (first === 'slow' || first === 'deaf') {
    cancelSlow = () => {
      process.send({ id, ok: false, error: 'run aborted' });
      return first === 'slow';
    };
    process.send({ slowStarted: true });
    return;
  }
  if (first === 'crash') {
    process.exit(3);
  }
  if (first === 'silence') {
    reply(id, {
      outcome: 'no-speech',
      text: '',
      language: null,
      missed: false,
    });
    return;
  }
  if (first === 'fail') {
    process.send({ id, ok: false, error: 'out of memory' });
    return;
  }
  if (op === 'partial') {
    reply(id, {
      settled: request.words.join(' '),
      settledSamples: 8,
      spokenSamples: 16000,
      tail: '',
      missed: true,
    });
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
