# astrea-mcp

Conector **MCP** (Model Context Protocol) não oficial para o [Astrea](https://astrea.net.br) (Aurum Software): ele deixa assistentes de IA como o Claude consultarem processos, andamentos, tarefas, contatos e publicações da sua conta.

A autenticação usa **e-mail e senha**, os mesmos do app web. O conector faz login na API interna do Astrea, guarda o token de sessão em memória e refaz o login quando a sessão expira.

> ⚠️ Projeto não oficial e sem vínculo com a Aurum. Ele usa a API interna do app web, que pode mudar sem aviso. Use com uma conta sua e respeite os Termos de Uso do Astrea.

## Instalação

```bash
git clone https://github.com/<seu-usuario>/astrea-mcp.git
cd astrea-mcp
npm install
npm run build
cp .env.example .env   # preencha ASTREA_EMAIL e ASTREA_PASSWORD
npm run check-login    # testa o login
```

O arquivo `.env` está no `.gitignore`: **nunca** commite suas credenciais.

### 2FA

Se a conta usa autenticação em dois fatores, defina `ASTREA_OTP` com o código atual antes de iniciar. O código vale só para aquele login.

## Uso no Claude

### Claude Code

```bash
claude mcp add astrea \
  -e ASTREA_EMAIL=seu-email@exemplo.com \
  -e ASTREA_PASSWORD='sua-senha' \
  -- node /caminho/para/astrea-mcp/dist/index.js
```

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "astrea": {
      "command": "node",
      "args": ["/caminho/para/astrea-mcp/dist/index.js"],
      "env": {
        "ASTREA_EMAIL": "seu-email@exemplo.com",
        "ASTREA_PASSWORD": "sua-senha"
      }
    }
  }
}
```

## Ferramentas

| Ferramenta | O que faz |
|---|---|
| `astrea_whoami` | Dados do usuário logado (sem token) |
| `astrea_list_active_users` | Usuários ativos do escritório |
| `astrea_query_cases` | Busca processos/casos (`POST /case/query`) |
| `astrea_get_case` | Detalhes de um processo/caso |
| `astrea_get_case_customers` | Clientes de um processo/caso |
| `astrea_get_case_history` | Resumo dos andamentos |
| `astrea_query_history` | Consulta de históricos com filtros |
| `astrea_get_case_tasks` | Tarefas de um processo/caso |
| `astrea_get_case_appointments` | Compromissos de um processo/caso |
| `astrea_get_contact` | Detalhes de um contato |
| `astrea_find_contact_by_document` | Contato por CPF/CNPJ |
| `astrea_list_clippings` | Publicações/intimações por status |
| `astrea_get_clipping` | Detalhe de uma publicação |
| `astrea_request` | Chamada genérica à API REST v2 (`/api/v2/...`) |
| `astrea_endpoint` | Chamada genérica aos métodos legados (`/_ah/api/<api>/v1/...`) |

As ferramentas genéricas aceitam métodos de escrita (POST/PUT/DELETE) e estão marcadas como destrutivas, para que o cliente peça confirmação antes de usá-las.

## Como a API funciona

Mapeado a partir do front-end web do Astrea:

- Base: `https://app.astrea.net.br/api/v2`
- Login: `POST /session/login` com `{ "username": "...", "password": "..." }`. A resposta traz os dados do usuário e o token em `session`.
- 2FA: `POST /session/login/two-factor` com `{ "code": "..." }`
- Demais chamadas: header `Authorization: Bearer <session>`
- Logout: `POST /session/logout`
- Parte das operações usa Google Cloud Endpoints em `/_ah/api/<api>/v1/<método>`, com o header `AstreaWeb: true`.

Os formatos dos corpos de consulta (`/case/query`, `/historical/query-history`) ainda não foram validados contra a API real. Para descobrir os filtros, abra o DevTools do navegador na aba **Network** enquanto usa o app e copie o payload.

## Licença

MIT
