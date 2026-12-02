#!/usr/bin/env bash
# ============================================================================
# Gera a Autoridade Local (CA) e o certificado do servidor para ativar o HTTPS
# — necessário para instalar o site como APLICATIVO no Android/iOS.
#
# Uso:        bash tools/gerar-certificado.sh [IPs extras...]
# Requisito:  openssl   (no Termux: pkg install openssl-tool)
#
# - A CA (ca.crt) é criada UMA única vez: é ela que você instala nos celulares.
# - O certificado do servidor pode ser recriado sempre que o IP do Wi-Fi mudar
#   (basta rodar este script de novo — os celulares não precisam de nada novo).
# ============================================================================
set -e
cd "$(dirname "$0")/.."
mkdir -p data/certs
cd data/certs

# Detecta os IPs locais do aparelho + IPs extras passados na linha de comando
IPS=$(node -e "
const os = require('os');
const out = new Set();
const ifs = os.networkInterfaces();
for (const k of Object.keys(ifs)) for (const i of (ifs[k] || [])) {
  if (i.family === 'IPv4' && !i.internal) out.add(i.address);
}
console.log([...out].join(' '));
")
IPS="$IPS $*"

SAN="DNS:localhost,IP:127.0.0.1"
for ip in $IPS; do
  SAN="$SAN,IP:$ip"
done
echo "➡️  O certificado valerá para: $SAN"

# 1) Autoridade local (instalar 1x em cada celular)
if [ ! -f ca.key ]; then
  openssl genrsa -out ca.key 2048
  openssl req -x509 -new -key ca.key -sha256 -days 3650 \
    -subj "/CN=Pedidos Cafe - Autoridade Local" -out ca.crt
  echo "✅ Autoridade local criada (data/certs/ca.crt)."
else
  echo "ℹ️  Autoridade local já existia — os celulares já configurados continuam valendo."
fi

# 2) Certificado do servidor (recriar quando o IP mudar)
openssl genrsa -out server.key 2048
openssl req -new -key server.key -subj "/CN=pedidos-cafe" -out server.csr
printf "subjectAltName=%s\n" "$SAN" > san.cnf
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -days 825 -sha256 -extfile san.cnf -out server.crt
rm -f server.csr san.cnf
chmod 600 ca.key server.key

echo ""
echo "✅ Pronto! Reinicie o servidor (npm start) — ele abrirá também em https na porta 3443."
echo ""
echo "   Em cada celular (apenas na 1ª vez):"
echo "   1. Baixe o certificado abrindo:  http://IP-DO-SERVIDOR:3000/ca.crt"
echo "   2. Android: Configurações → Segurança → Criptografia e credenciais →"
echo "      Instalar certificado → Certificado de CA → escolha o arquivo baixado."
echo "   3. iPhone: abra o arquivo baixado → Ajustes → Perfil baixado → Instalar;"
echo "      depois Ajustes → Geral → Sobre → Confiança de certificados → ativar."
echo ""
echo "   Depois abra  https://IP-DO-SERVIDOR:3443/cozinha  e instale como app."
