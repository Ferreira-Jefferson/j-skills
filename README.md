# j-skills

<div align="center">

![Skills](https://img.shields.io/badge/skills-10-6366f1?style=for-the-badge)
![Claude Code](https://img.shields.io/badge/Claude_Code-compatible-f97316?style=for-the-badge&logo=anthropic&logoColor=white)
![License](https://img.shields.io/badge/license-GPL--3.0-22c55e?style=for-the-badge)

**Skills pessoais para Claude Code — workflows complexos executados com consistência.**


</div>

---

## O que são skills?

Skills são instruções estruturadas que ensinam o Claude Code a executar workflows complexos de forma consistente. Cada skill fica numa pasta com um `SKILL.md` (ponto de entrada) e arquivos auxiliares com o detalhe de cada fase.

```
j-skills/
├── disciplina-de-codigo/   # 4 regras para qualquer trabalho com código
├── error-memory/           # memória persistente de erros
├── feature-first/          # arquitetura por feature, otimizada para IA
├── frontend-design/        # design de interface com identidade própria
├── frontend-foundations/   # fundações e auditoria de frontend
├── impeccable/             # design, crítica e polimento de interface
├── levantar-solicitacoes/  # vídeo ou áudio do cliente → relatório de solicitações
├── portugues-estruturado/  # português técnico simples (ASD-STE100)
├── suite-de-testes/        # suite de testes rápida e confiável
├── tlc-spec-driven/        # planejar e implementar feature em 4 fases
├── ferramentas/            # ferramentas de apoio ao Claude Code (não são skills)
│   ├── checklist-agents/   #   to-do compartilhado com os subagentes
│   └── vigia/              #   observa processo longo sem gastar LLM
├── configuracoes/          # ajustes do Claude Code, com instalador
│   └── compact/            #   compact em 300 mil, com opção de segurar até 500 mil
└── MELHORIAS.md            # registro das melhorias, com data e benefício
```

---

## Índice

### Skills

| Skill | Para quê |
|---|---|
| [disciplina-de-codigo](disciplina-de-codigo/) | Não presumir, fazer o mínimo, mudar de forma cirúrgica, definir o critério de sucesso antes. |
| [error-memory](error-memory/) | Consultar e guardar erros já resolvidos para evitar retry loops. |
| [feature-first](feature-first/) | Estruturar o projeto por feature, com fronteiras claras para IA. |
| [frontend-design](frontend-design/) | Criar interface com identidade própria, sem visual genérico. |
| [frontend-foundations](frontend-foundations/) | Montar ou auditar as fundações de um frontend. |
| [impeccable](impeccable/) | Desenhar, criticar, auditar e polir interface. |
| [levantar-solicitacoes](levantar-solicitacoes/) | Transformar vídeo ou áudio de cliente num relatório de bugs e pedidos, com prints e critério de aceite. |
| [portugues-estruturado](portugues-estruturado/) | Escrever em português técnico simples, inspirado no ASD-STE100. Inclui script que mede o texto. |
| [suite-de-testes](suite-de-testes/) | Projetar ou consertar uma suite de testes lenta ou flaky. |
| [tlc-spec-driven](tlc-spec-driven/) | Planejar e implementar uma feature em 4 fases, com rastreio de requisitos. |

### Ferramentas

Ferramentas não são skills. Cada uma tem um README com instalação e uso.

| Ferramenta | Para quê |
|---|---|
| [checklist-agents](ferramentas/checklist-agents/) | To-do compartilhado por sessão. O agente principal vê uma linha por subagente, sem abrir transcript. |
| [vigia](ferramentas/vigia/) | Observa um processo longo sem gastar LLM. Age uma vez só, quando ele termina ou trava. |

### Configurações

| Configuração | Para quê |
|---|---|
| [compact](configuracoes/compact/) | Compact automático em ~300 mil tokens, com instruções de resumo. O Claude segura o compact até 500 mil numa tarefa que precisa. Instala com um comando. |

O histórico das melhorias, com o motivo e o benefício de cada uma, está em
[MELHORIAS.md](MELHORIAS.md).

---

## Skills

### `error-memory` ![trigger](https://img.shields.io/badge/trigger-automático_após_2_falhas-ef4444?style=flat-square) ![version](https://img.shields.io/badge/version-1.0.0-94a3b8?style=flat-square)

Memória persistente de erros e soluções. Evita retry loops consultando uma base de conhecimento de problemas já resolvidos antes de tentar de novo.

| Workflow | Quando |
|----------|--------|
| **LOOKUP** | Após 2 falhas consecutivas na mesma operação |
| **SAVE** | Após resolver um problema novo que exigiu 2+ tentativas |
| **MAINTAIN** | Quando um arquivo de categoria passar de 80 entradas |

Mantém base categorizada em `.claude/memory/errors/` — `supabase`, `git`, `deploy`, `typescript`, `database`, `runtime`, `network`, `windows`, `tooling`.

---

### `frontend-foundations` ![trigger](https://img.shields.io/badge/trigger-greenfield_ou_auditoria-6366f1?style=flat-square) ![version](https://img.shields.io/badge/version-1.0.0-94a3b8?style=flat-square)

Fundações de qualidade para projetos frontend. Dois modos:

| Modo | Quando usar | Arquivos-chave |
|------|-------------|----------------|
| 🌱 **Greenfield** | Iniciando projeto novo | `setup-checklist.md` + `structure.md` + `templates/` |
| 🔎 **Auditoria** | Avaliando projeto existente | `audit-playbook.md` + `anti-patterns.md` |

**10 princípios cobertos:** tamanho de arquivo, duas camadas de componentes, reuso com governança, camadas distintas, regra de estilo, cobertura real, hooks como primitivos, resiliência por default, ADRs obrigatórios, tokens de design centralizados.

Inclui **templates prontos** para componentes, hooks, páginas, stores e testes.

---

### `feature-first` ![trigger](https://img.shields.io/badge/trigger-estrutura_de_projeto_ou_arquitetura-6366f1?style=flat-square) ![version](https://img.shields.io/badge/version-1.0.0-94a3b8?style=flat-square)

Arquitetura por feature, otimizada para desenvolvimento assistido por IA. Agnóstica de stack (Python, TS/JS, Go, Rust, Java).

| Princípio | O quê |
|-----------|-------|
| **Co-location radical** | Tudo da feature fica na pasta da feature — handlers, UI, testes, migrations, fixtures |
| **Regra do 3** | Código vai para `shared/` só após 3 módulos usarem o mesmo (evita abstração prematura) |
| **`shared/` é infra, não utils** | Sem pastas-lixeira; só DB, logger, HTTP, auth, fila, contratos |
| **Módulo nunca importa módulo** | Comunicação entre módulos via contratos em `shared/contracts/`; import cruzado falha no build |
| **MODULE.md por módulo** | Arquivo de ~50 linhas por pasta de feature — agente lê 1 arquivo e entende o módulo inteiro |
| **AGENTS.md na raiz** | Primeiro arquivo que o agente lê; descreve layout, comandos e convenções |

Inclui templates prontos para MODULE.md, AGENTS.md, scaffold de módulo e configs de enforcement de fronteira por stack (Python/TS/Go/Rust/Java).

---

## Como usar

**Skill.** Copie a pasta da skill para um destes lugares:

- `.claude/skills/` do projeto: a skill vale só naquele projeto;
- `~/.claude/skills/`: a skill vale em todos os projetos da máquina.

O Claude Code carrega a skill sozinho pelo `SKILL.md` da pasta.

**Ferramenta.** Siga o README da pasta da ferramenta.

**Configuração.** Rode o instalador da pasta. Exemplo:

```
node configuracoes/compact/instalar.mjs
```

---

<div align="center">
<sub>crafted by: Jefferson</sub>
</div>
