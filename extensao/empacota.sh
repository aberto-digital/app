#!/bin/sh
# Gera downloads/extensao-abertocore.zip, o arquivo que Buscar leads oferece para baixar.
# Rode sempre que mudar a extensão, e atualize VERSAO_EXT em core/busca-leads-ui.js. tests/extensao/pacote.test.js confere os dois.
set -e
raiz=$(cd "$(dirname "$0")/.." && pwd); tmp=$(mktemp -d)
mkdir -p "$raiz/downloads" "$tmp/abertocore-extensao"
cp "$raiz"/extensao/*.js "$raiz"/extensao/*.html "$raiz"/extensao/manifest.json "$tmp/abertocore-extensao/"
rm -f "$raiz/downloads/extensao-abertocore.zip"
(cd "$tmp" && zip -qrX "$raiz/downloads/extensao-abertocore.zip" abertocore-extensao)
rm -rf "$tmp"
