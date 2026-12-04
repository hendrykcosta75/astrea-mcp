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

Todas foram testadas contra a API real (criar → editar → ler → excluir, com limpeza no final).

| Área | Leitura | Escrita |
|---|---|---|
| Geral | `astrea_whoami`, `astrea_list_users`, `astrea_search` | — |
| Processos e casos | `astrea_list_cases`, `astrea_get_case`, `astrea_get_case_customers`, `astrea_list_case_events` (tarefas, compromissos, prazos, audiências) | `astrea_create_case`, `astrea_update_case`, `astrea_delete_case` |
| Andamentos | `astrea_get_case_history`, `astrea_get_history` | `astrea_add_history`, `astrea_update_history`, `astrea_delete_history` |
| Contatos | `astrea_list_contacts`, `astrea_get_contact`, `astrea_find_contact_by_document` | `astrea_create_contact`, `astrea_update_contact`, `astrea_delete_contact` |
| Tarefas | `astrea_list_task_lists`, `astrea_get_task` | `astrea_create_task`, `astrea_update_task`, `astrea_set_task_done`, `astrea_delete_task` |
| Agenda | `astrea_get_appointment` | `astrea_create_appointment`, `astrea_update_appointment`, `astrea_delete_appointment` |
| Publicações | `astrea_list_clippings` (RECEIVED, ASSIGNED, REJECTED) | — |
| Genéricas | — | `astrea_request` (`/api/v2/...`), `astrea_endpoint` (`/_ah/api/...`) |

Ferramentas de exclusão e as genéricas são marcadas como destrutivas, para o cliente pedir confirmação.

Limitações conhecidas:
- Prazos e audiências só podem ser lidos (`astrea_list_case_events`); no Astrea eles nascem de processos judiciais/publicações.
- `astrea_create_case` cria casos (não judiciais), sempre privados. Processos judiciais são cadastrados pela busca automática do Astrea.
- Horários de compromissos e andamentos são interpretados no horário de Brasília (UTC−3).

## Testes

```bash
npm run smoke            # leitura + escrita (cria e apaga registros "TESTE MCP")
npm run smoke -- --read  # somente leitura
```

## Como a API funciona

Mapeado a partir do front-end web do Astrea:

- Base: `https://app.astrea.net.br/api/v2`
- Login: `POST /session/login` com `{ "username": "...", "password": "..." }`. A resposta traz os dados do usuário e o token em `session`.
- 2FA: `POST /session/login/two-factor` com `{ "code": "..." }`
- Demais chamadas: header `Authorization: Bearer <session>`
- Logout: `POST /session/logout`
- Parte das operações usa Google Cloud Endpoints em `/_ah/api/<api>/v1/<método>`, com o header `AstreaWeb: true`.

Os métodos do Cloud Endpoints têm documento de discovery público em `/_ah/api/discovery/v1/apis`.

## Licença

MIT
