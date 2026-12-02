# TaskZone

Lista pessoal de tarefas em português para computador e celular. Crie tarefas com descrição, prazo e prioridade; conclua, reabra ou arquive. Clique no nome para editar.

A barra lateral separa as tarefas em **Todas abertas**, **Hoje**, **Próximos 7 dias**, **Atrasadas**, **Concluídas** e **Arquivo**, com contadores e um anel de progresso. As tarefas abertas aparecem agrupadas por prazo (Atrasadas, Hoje, Amanhã, Esta semana, Mais tarde, Sem prazo). Há campo de adição rápida (Enter), busca (atalho `/`) e modo escuro automático.

## Como os dados são salvos

As tarefas ficam salvas automaticamente no próprio navegador (`localStorage`, chave `taskzone_tarefas`). Não precisa de conta nem de servidor.

- Os dados ficam só naquele navegador e aparelho. Limpar os dados do site apaga a lista.
- Para guardar uma cópia ou levar as tarefas para outro aparelho, use **Exportar backup** (gera `taskzone-backup.json`) e depois **Importar backup** no outro navegador. A importação junta as tarefas e ignora as que já existem.

## Rodar localmente

Sirva a pasta com `python3 -m http.server` e abra `http://localhost:8000`. Para publicar, basta enviar os arquivos para qualquer hospedagem estática, como o GitHub Pages.
