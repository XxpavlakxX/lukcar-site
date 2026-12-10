# LukCar | Estética Automotiva — site com cartão fidelidade

Site da **LukCar** (estética automotiva, Gravataí/RS, dono Lucas, Instagram
[@_lukcar](https://www.instagram.com/_lukcar), WhatsApp
[wa.me/5551992435957](https://wa.me/5551992435957)).

Tudo num site só: capa com a logo original, serviços, galeria com fotos reais
do perfil, dúvidas frequentes, localização, agendamento pelo WhatsApp com
escolha de data e hora, cartão fidelidade integrado na faixa dourada
(**a cada 10 lavagens, a 10ª é GRÁTIS**), verificação de robô
("Não sou um robô" + continha conferida no servidor) e área privada do Lucas
para confirmar lavagens.

## Stack

- **Node.js 20+** com **Express** (única dependência; sem dependências nativas)
- Banco de dados em arquivo JSON (`data/db.json`) com escrita atômica
  (grava num arquivo temporário e renomeia)
- Senha do dono guardada com hash **scrypt** (crypto nativo do Node)
- Frontend estático em `public/` (HTML + CSS + JS, sem build)

## Rodar localmente

```bash
npm install
npm start
```

Abra http://localhost:3000 (ou a porta definida na variável `PORT`).

## Publicar no Render (plano gratuito)

1. Crie uma conta no [GitHub](https://github.com) e suba este projeto para um
   repositório (os arquivos `node_modules/` e `data/db.json` já estão no
   `.gitignore` e não vão para o repositório).
2. Crie uma conta no [Render](https://render.com) e conecte sua conta GitHub.
3. No Render, clique em **New → Web Service** e escolha o repositório.
4. Configurações:
   - **Environment:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - O Render define a variável `PORT` automaticamente.
5. Clique em **Create Web Service**. Em poucos minutos o site estará no ar
   num endereço tipo `https://lukcar.onrender.com`.

> **Atenção:** no plano gratuito do Render, os arquivos do servidor são
> apagados quando o serviço reinicia ou fica muito tempo sem acesso
> (o plano gratuito também "dorme" após inatividade e demora alguns
> segundos para acordar). Isso significa que os clientes e carimbos salvos
> em `data/db.json` podem se perder num reinício. Para uso definitivo,
> o ideal é um disco persistente do Render (plano pago) ou migrar o
> banco para um serviço gratuito como o MongoDB Atlas, o Supabase ou o
> Neon. O código está organizado para essa troca ser simples.

## Domínio próprio

Para usar um domínio como `lukcar.com.br`:

1. Compre o domínio num registrador (ex.: Registro.br, Hostinger, GoDaddy —
   custa cerca de R$ 40 por ano).
2. No painel do Render, abra o serviço → **Settings → Custom Domains** →
   **Add Custom Domain** e informe o domínio.
3. No painel do registrador, crie o registro indicado pelo Render
   (geralmente um registro `CNAME` apontando para o endereço `.onrender.com`).
4. Aguarde a propagação do DNS (de minutos a algumas horas).

## Endpoints da API

| Método | Rota | Descrição |
| ------ | ---- | --------- |
| POST | `/api/challenge` | Gera a continha da verificação de robô |
| POST | `/api/verify` | Confere a resposta e devolve um passe (10 min, 1 tentativa por pergunta) |
| POST | `/api/clients` | Cria ou busca cliente por nome + WhatsApp (exige passe) |
| GET | `/api/clients/:whatsapp` | Mostra o cartão do cliente (exige passe) |
| GET | `/api/owner/status` | Diz se o dono já criou a senha |
| POST | `/api/owner/setup` | Cria a senha do dono no primeiro acesso (exige passe) |
| POST | `/api/owner/login` | Login do dono (exige passe; limite de tentativas) |
| POST | `/api/owner/change-password` | Altera a senha do dono (exige login) |
| GET | `/api/owner/clients` | Lista todos os clientes (exige login) |
| POST | `/api/owner/confirm-wash` | Confirma uma lavagem (exige login) |
| POST | `/api/owner/undo` | Desfaz um carimbo (exige login) |
| POST | `/api/owner/redeem` | Resgata a lavagem grátis e começa um novo cartão (exige login) |

## Fotos

A logo (`public/img/logo.jpg`) e as 3 primeiras fotos da galeria
(`public/img/galeria-1.jpg` a `galeria-3.jpg`) foram recortadas dos prints do
perfil @_lukcar. Os outros 3 itens da galeria são cartões estilizados — para
trocar por fotos reais, basta substituir os arquivos em `public/img/` ou
adicionar novas `<figure>` em `public/index.html`.

## Segurança

- Nenhuma senha real está no código: a senha do dono começa vazia e é criada
  pelo Lucas no primeiro acesso (mínimo 6 caracteres, com letras e números).
- A senha é guardada apenas como hash scrypt; nem o dono do servidor consegue
  lê-la.
- A verificação de robô é conferida no servidor — marcar a caixinha no
  navegador sem acertar a continha não libera nada.
