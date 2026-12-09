# Estoque para Redes de Quiosques — Escopo das versões (HNPROTEC)

> Documento só de escopo. Nada de desenvolvimento, contratação de provedor, conta em loja ou publicação sem o Aprovado da Helena. Prazos são estimativas do Gerente de Projeto. Preços: o CIO leva para aprovação da Helena.

## Versão 1 — Modelo de demonstração (pronto, local)
Rede fictícia "Açaí Modelo" (3 quiosques, 45 dias de histórico). Cadastros, ficha técnica, entradas com lote e validade, Venda rápida com preço, transferências, contagem, perfis gestor e operador, tela de Usuários, painel consolidado (mínimo, validade, sugestão de compra), relatórios CSV e modo sem internet básico.

## Versão 2 — Implantação Puro Açaí
Dados reais do cliente, modo sem internet completo, publicação com HTTPS (VM ou servidor do cliente), backup externo. Ficha técnica e modo sem internet básico no preço base (recomendação do CIO, aguardando decisão da Helena).

## Versão 3 — Emissão de nota fiscal (NFC-e)
- Venda salva como cupom (preço e forma de pagamento do momento) e nota gerada automaticamente; cupom em PDF/QR Code; cancelamento no prazo; contingência sem internet; painel de notas; XMLs para a contabilidade.
- Cadastro fiscal: NCM, CFOP e tributação por produto; CNPJ/filial por quiosque.
- Cliente fornece: certificado A1, credenciamento na SEFAZ-CE (CSC da NFC-e) e dados fiscais validados pelo contador dele.
- Emissão por API de emissor terceirizado (custo por nota ou mensal, repassado ao cliente).
- Infra: certificado A1 criptografado no servidor, nunca no repositório; XMLs guardados por 5 anos no backup externo.
- Risco: Contador confirmar a regra atual do Ceará para varejo.
- Prazo estimado: 3 a 4 semanas, com homologação.

## Versão 4 — Maquininha e Pix
- Pix: QR Code dinâmico com o valor da venda; confirmação automática baixa a venda.
- Maquininha: valor enviado direto à máquina; homologação com uma operadora (a que o cliente usa: Mercado Pago Point, Stone ou PagSeguro).
- Conciliação venda × recebimento, estorno e relatório por forma de pagamento.
- Com a v3 ativa, a nota sai só após pagamento aprovado.
- Infra: confirmações chegam por webhook, exigem sistema publicado com HTTPS (não funciona só local).
- Risco: cada operadora extra é escopo à parte; servidor precisa estar no ar na hora da venda (risco de VM única).
- Prazo estimado: 3 a 4 semanas.

## Versão 5 — App de celular (Android e iPhone)
- Mesmo app empacotado para Play Store e App Store, mesma API, sem refazer telas.
- Entra: push (mínimo, validade, sugestão de compra), leitor de código de barras pela câmera, modo sem internet mais robusto, login com biometria; Tap to Pay junto com a v4 quando a operadora suportar.
- Contas nas lojas no nome e por conta do cliente: Google US$ 25 (uma vez), Apple US$ 99/ano. Dependem do Aprovado da Helena.
- Infra: API publicada em HTTPS; build iOS por CI em nuvem com macOS.
- Risco: a Apple costuma recusar site empacotado, então push, câmera e biometria precisam estar no primeiro envio; revisão das lojas a cada atualização.
- Prazo estimado: 2 a 3 semanas, começando pelo Android.
