export default () => {
  let requests = 0;
  return { chat: { label: 'Package fixture', configured: true,
    async *stream() {
      if (++requests === 2) process.exit(1);
      yield 'Packaged reply.';
    },
  } };
};
