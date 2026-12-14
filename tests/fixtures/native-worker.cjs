const mode = process.argv[2];
if (mode === 'fail') process.exit(1);
else if (mode === 'wait') setInterval(() => {}, 1000);
else if (mode === 'transcribe') {
  let bytes = 0;
  process.stdin.on('data', chunk => { bytes += chunk.length; });
  process.stdin.on('end', () => process.stdout.write(JSON.stringify({ text: `Received ${bytes} bytes` })));
}
