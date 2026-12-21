export function errorHandler(err, _req, res, _next) {
  const rawMsg = err instanceof Error ? err.message : 'Erro interno no gateway.';
  const statusCode = err?.statusCode || err?.output?.statusCode || 500;

  const friendlyMsg =
    rawMsg === 'bad-request' || (statusCode === 400 && rawMsg.includes('bad-request'))
      ? 'O WhatsApp recusou o envio (sessão desatualizada). Desconecte a instância e leia o QR Code novamente.'
      : rawMsg;

  if (statusCode >= 500) {
    console.error(`[Gateway:ERROR] (${statusCode})`, rawMsg);
  }

  res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
    error: statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
    message: friendlyMsg
  });
}
