function printStartup(info, host, port, localIPv4s) {
  console.log(`\nCentro de Custos — ${info.instance.name}`);
  console.log(`Banco: ${info.mode === 'pglite' ? `local (${info.dataDir})` : 'PostgreSQL central'}`);
  console.log(`Abrir no navegador: http://localhost:${port}`);
  if (host === '0.0.0.0') localIPv4s().forEach((ip) => console.log(`Rede local: http://${ip}:${port}`));
  console.log(`Reports: ${process.env.REPORT_API_URL ? 'entrega central habilitada' : 'fila local aguardando configuração central'}.`);
  console.log(`Cloud Sync: ${process.env.SYNC_API_URL ? 'API corporativa configurada' : 'aguardando configuração'}.\n`);
}

module.exports = { printStartup };
