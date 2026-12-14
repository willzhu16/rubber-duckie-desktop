export default () => ({ chat: { label: 'Package fixture', configured: true,
  async *stream() { yield 'Packaged reply.'; },
} });
