# astrea-mcp

Conector **MCP** (Model Context Protocol) não oficial para o [Astrea](https://astrea.net.br) (Aurum Software): ele deixa assistentes de IA como o Claude consultarem e operarem processos, andamentos, tarefas, agenda, prazos, audiências, atendimentos, publicações, Kanban e financeiro da sua conta.

A autenticação usa **e-mail e senha**, os mesmos do app web. O conector faz login na API interna do Astrea, guarda o token de sessão em memória e refaz o login quando a sessão expira.

> ⚠️ Projeto não oficial e sem vínculo com a Aurum. Ele usa a API interna do app web, que pode mudar sem aviso. Use com uma conta sua e respeite os Termos de Uso do Astrea.

## Instalação

```bash
git clone https://github.com/hendrykcosta75/astrea-mcp.git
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

Recomendado: deixar as credenciais só no `.env` e passar o arquivo ao Node.

```bash
claude mcp add astrea -- node --env-file=/caminho/para/astrea-mcp/.env /caminho/para/astrea-mcp/dist/index.js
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

São 92 ferramentas. O `npm run smoke` testa todas contra a API real (criar → editar → ler → excluir, com limpeza no final): 132/132 OK na versão 0.3.0. As exceções estão nas limitações abaixo.

| Área | Leitura | Escrita |
|---|---|---|
| Geral | `astrea_whoami`, `astrea_list_users`, `astrea_search` | — |
| Processos e casos | `astrea_list_cases`, `astrea_get_case`, `astrea_get_case_customers`, `astrea_list_case_events` | `astrea_create_case`, `astrea_update_case`, `astrea_toggle_case_active` (arquivar/reativar), `astrea_toggle_case_important`, `astrea_delete_case` |
| Andamentos | `astrea_get_case_history`, `astrea_get_history` | `astrea_add_history`, `astrea_update_history`, `astrea_delete_history` |
| Contatos | `astrea_list_contacts`, `astrea_get_contact`, `astrea_find_contact_by_document` | `astrea_create_contact`, `astrea_update_contact`, `astrea_delete_contact` |
| Tarefas | `astrea_list_task_lists`, `astrea_get_task` | `astrea_create_task`, `astrea_update_task`, `astrea_set_task_done`, `astrea_delete_task` |
| Agenda e compromissos | `astrea_list_agenda` (período, todos os tipos), `astrea_get_appointment` | `astrea_create_appointment`, `astrea_update_appointment`, `astrea_set_appointment_status`, `astrea_delete_appointment` |
| Prazos | `astrea_get_deadline` | `astrea_create_deadline`, `astrea_update_deadline`, `astrea_set_deadline_status`, `astrea_delete_deadline` |
| Audiências | `astrea_get_hearing` | `astrea_create_hearing`, `astrea_update_hearing`, `astrea_set_hearing_status`, `astrea_delete_hearing` |
| Comentários (tarefa, prazo, audiência, compromisso, andamento) | `astrea_list_comments` | `astrea_add_comment`, `astrea_delete_comment` |
| Etiquetas | `astrea_list_tags` | `astrea_create_tag`, `astrea_set_tag` (aplicar/remover em tarefa, processo, prazo, audiência, compromisso, publicação, andamento), `astrea_delete_tag` |
| Kanban | `astrea_list_kanbans`, `astrea_list_kanban_cards` | `astrea_move_kanban_card` (prazos/audiências entram no quadro com `kanbanId` + `kanbanColumnId`) |
| Atendimentos | `astrea_list_consultings`, `astrea_get_consulting`, `astrea_list_consulting_notes` | `astrea_create_consulting`, `astrea_update_consulting`, `astrea_set_consulting_active`, `astrea_add_consulting_note`, `astrea_delete_consulting` |
| Publicações | `astrea_list_clippings`, `astrea_get_clipping` | `astrea_clipping_action` (descartar/reabrir/bloquear), `astrea_assign_clipping` (tratar como andamento) |
| Financeiro | `astrea_list_accounts`, `astrea_list_categories`, `astrea_list_entries` | `astrea_create_entry`, `astrea_toggle_entry_done`, `astrea_delete_entry` |
| Honorários e despesas | `astrea_list_honoraries`, `astrea_get_honorary`, `astrea_list_expenses`, `astrea_get_expense` | `astrea_create_honorary`, `astrea_delete_honorary`, `astrea_create_expense`, `astrea_delete_expense` |
| Timesheet | `astrea_list_activity_types`, `astrea_list_timesheets` | `astrea_save_activity_type`, `astrea_delete_activity_type`, `astrea_create_timesheet`, `astrea_delete_timesheet` |
| Alertas e workflows | `astrea_list_alerts`, `astrea_list_workflows` | `astrea_dismiss_alert` |
| Genéricas | — | `astrea_request` (`/api/v2/...`), `astrea_endpoint` (`/_ah/api/...`) para o que não tiver ferramenta própria |

Ferramentas de exclusão e as genéricas são marcadas como destrutivas, para o cliente pedir confirmação.

Limitações conhecidas:
- **Uma sessão por usuário:** o Astrea mantém só uma sessão ativa por login. Quando o conector entra, a sessão aberta no navegador com o mesmo usuário cai (e vice-versa). Use um usuário dedicado para o conector, se puder.
- Publicações (`astrea_get_clipping`, `astrea_clipping_action`, `astrea_assign_clipping`) e `astrea_dismiss_alert` seguem o formato do app web, mas não foram testadas de ponta a ponta porque a conta de teste não tinha publicações nem alertas.
- Receitas (`ENTRY_IN`) exigem um cliente (`contactId`). Categorias são identificadas pelo `objectId` de `astrea_list_categories`.
- Lançamento de horas exige um tipo de atividade e não aceita data futura.
- `astrea_create_case` cria casos (não judiciais), sempre privados. Processos judiciais são cadastrados pela busca automática do Astrea.
- Horários de compromissos e andamentos são interpretados no horário de Brasília (UTC−3).

## Testes

```bash
npm run smoke            # leitura + escrita (cria e apaga registros "TESTE MCP")
npm run smoke -- --read  # somente leitura
npm run smoke -- --cleanup  # só remove sobras "TESTE MCP" de execuções interrompidas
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
