// Gravador que não faz o que deve: `ROOM_LOG_TEST_BROKEN` = hang (não responde),
// die (sai no primeiro pedido) ou abort (queda nativa).
process.on('message', () => {
  if (process.env.ROOM_LOG_TEST_BROKEN === 'die') process.exit(1);
  if (process.env.ROOM_LOG_TEST_BROKEN === 'abort') process.abort();
});
process.on('disconnect', () => process.exit(0));
