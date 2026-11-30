#!/usr/bin/env bash
# vigia.sh: vigia UM processo longo, sem LLM.
# O vigia só observa. Ele nunca mata nem reinicia o processo vigiado.
# Quando algo acontece, o vigia age uma única vez e encerra:
#   - modo padrão: chama o `claude -p` com o prompt do caso;
#   - modo --so-avisar: imprime um resumo e sai com o código do caso.
# Ajuda completa: vigia.sh --help

set -u
export PATH="/usr/bin:/mingw64/bin:$PATH"
export LC_ALL=C.UTF-8

# A pasta deste script. Os outros arquivos do vigia ficam ao lado dele.
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# O arquivo do token OAuth de longa duração (claude setup-token).
# O vigia lê o token só na hora de chamar o claude -p. Veja autentica_claude.
TOKEN_ARQ="${VIGIA_TOKEN_ARQUIVO:-${HOME:-}/.claude-tools/vigia/oauth-token}"
TOKEN_ARQ="$(cygpath -u "$TOKEN_ARQ")"

ajuda() {
    sed -e "s|@VIGIA@|$(cygpath -m "$AQUI/vigia.sh")|g" \
        -e "s|@LANCAR@|$(cygpath -m "$AQUI/lancar.ps1")|g" \
        -e "s|@TOKEN@|$(cygpath -m "$TOKEN_ARQ")|g" <<'EOF'
vigia.sh: vigia um processo longo e age uma vez só quando ele termina ou trava.
O vigia nunca mata nem reinicia o processo.

Uso:
  bash "@VIGIA@" [opções] <nome> <pid_windows> <log> <pasta_saida> [filtro]

Argumentos:
  nome          nome curto do processo (ex.: treino). Use letras, números, ".", "-" e "_".
  pid_windows   PID do Windows do processo de mais alto nível.
                É o processo que termina com o código de saída real.
  log           arquivo com a saída do processo.
  pasta_saida   pasta onde o processo grava os resultados.
  filtro        regex (grep -E) das linhas deste processo no log. Padrão: "."
                Serve quando dois processos escrevem no mesmo log.

Opções (vêm antes dos argumentos):
  --ciclo MIN     minutos entre duas checagens. Inteiro >= 1. Padrão: 10.
  --limite MIN    minutos sem progresso até o caso "travado". Padrão: 60.
                  O limite nunca fica abaixo de 2 x ciclo.
  --projeto DIR   pasta do projeto. Padrão: a raiz git da pasta atual
                  (sem git: a pasta atual).
  --so-avisar     não chama o Claude. Imprime um resumo e sai com o código do caso.
  -h, --help      mostra esta ajuda.

Como escolher o ciclo:
  job de poucos minutos: --ciclo 1; dezenas de minutos: --ciclo 5; horas: --ciclo 10 ou mais.

Ajuste ao vivo (sem reiniciar o vigia):
  echo 5 > <projeto>/.claude/vigia/<nome>.ciclo
  O vigia lê esse arquivo a cada volta e registra a troca no vigia.log.

Códigos de saída:
  0   sucesso (no modo padrão: o Claude foi chamado e terminou)
  10  falha (só com --so-avisar)
  11  travado (só com --so-avisar)
  12  sem-codigo (só com --so-avisar): o vigia não leu o código de saída
      e o log não mostra erro. A sessão decide pela evidência (saída, log).
      Se o log mostra erro, o caso é falha (10), não sem-codigo.
  2   erro de uso
  3   a trava <nome>.chamado já existe: o caso já foi tratado.
      Para vigiar de novo com o mesmo nome, apague a trava.

Como obter o PID do Windows:
  - processo lançado no Git Bash:
        python treino.py > treino.log 2>&1 &
        cat /proc/$!/winpid
  - processo lançado no PowerShell:
        (Start-Process python -ArgumentList 'treino.py' -PassThru).Id
  - processo que já está rodando:
        tasklist /FI "IMAGENAME eq python.exe"      (no Git Bash: tasklist //FI ...)
  Atenção: use o processo de mais alto nível, o que termina com o código real.
  Não use o PID de um bash ou cmd que só embrulha o programa.

Exemplos:
  # Sessão aberta: lance com run_in_background. A sessão acorda quando o vigia sai.
  bash "@VIGIA@" --ciclo 5 --so-avisar treino 12345 logs/treino.log saida/

  # Dois processos no mesmo log: separe as linhas com o filtro.
  bash "@VIGIA@" --ciclo 10 --so-avisar redes 23456 run.log out/redes '^\[redes\]'

  # Sessão pode fechar: o Agendador de Tarefas roda o modo padrão (chama o claude -p).
  pwsh -NoProfile -File "@LANCAR@" -Agendar -Projeto C:\proj -Nome treino -Id 12345 `
      -Log C:\proj\logs\treino.log -Pasta C:\proj\saida -Ciclo 10

Arquivos:
  <projeto>/.claude/vigia/            pasta de estado (vigia.log, trava, código de saída, relatórios)
  <projeto>/.claude/vigia/prompts/    prompts do projeto (vencem os genéricos)
                                      um por caso: sucesso, falha, travado, sem-codigo
  <projeto>/.claude/vigia/permitidas.txt   regras extras do claude -p, uma por linha

Autenticação do claude -p (modo padrão, sem pessoa por perto):
  1. Se CLAUDE_CODE_OAUTH_TOKEN existe no ambiente, o claude -p usa esse token.
  2. Senão, se o arquivo do token existe e não está vazio, o vigia lê o token
     e o passa só para o claude -p. O token não vai para o ambiente do vigia.
     Arquivo: @TOKEN@
  3. Senão, o claude -p usa o login interativo (expira sem aviso).
  Crie o token com "claude setup-token" e grave-o no arquivo (só o token).
  O vigia.log registra só a fonte da autenticação, nunca o token.

Variáveis de ambiente:
  VIGIA_DIR       pasta de estado (padrão: <projeto>/.claude/vigia)
  VIGIA_PROMPTS   pasta de prompts que vence as outras
  VIGIA_PYTHON    Python do juiz de permissão (padrão: python do PATH)
  VIGIA_CLAUDE    executável do Claude (padrão: claude do PATH)
  VIGIA_TOKEN_ARQUIVO  arquivo do token OAuth (padrão: $HOME/.claude-tools/vigia/oauth-token)
  VIGIA_ERROS     regex de erro no log (padrão: Traceback|Error|Exception|out of memory|Killed)
  Para teste: VIGIA_CICLO_SEG e VIGIA_LIMITE_SEG (em segundos), VIGIA_SEM_CLAUDE=1.
EOF
}

erro_uso() {
    echo "vigia: $*" >&2
    echo "Veja a ajuda: vigia.sh --help" >&2
    exit 2
}

# Verdadeiro se o valor é um inteiro >= 1.
inteiro_pos() { [[ "${1:-}" =~ ^[0-9]+$ ]] && [ "$((10#$1))" -ge 1 ]; }

# Converte um caminho para o formato do Git Bash e o torna absoluto.
absoluto() {
    local c
    c=$(cygpath -u "$1")
    case "$c" in
        /*) printf '%s' "$c" ;;
        *)  printf '%s/%s' "$(pwd)" "$c" ;;
    esac
}

# ---------- opções ----------

CICLO_MIN=10
LIMITE_MIN=60
PROJETO=""
SO_AVISAR=0
while [ $# -gt 0 ]; do
    case "$1" in
        -h|--help)    ajuda; exit 0 ;;
        --ciclo)      [ $# -ge 2 ] || erro_uso "falta o valor de --ciclo"; CICLO_MIN="$2"; shift 2 ;;
        --ciclo=*)    CICLO_MIN="${1#*=}"; shift ;;
        --limite)     [ $# -ge 2 ] || erro_uso "falta o valor de --limite"; LIMITE_MIN="$2"; shift 2 ;;
        --limite=*)   LIMITE_MIN="${1#*=}"; shift ;;
        --projeto)    [ $# -ge 2 ] || erro_uso "falta o valor de --projeto"; PROJETO="$2"; shift 2 ;;
        --projeto=*)  PROJETO="${1#*=}"; shift ;;
        --so-avisar)  SO_AVISAR=1; shift ;;
        --)           shift; break ;;
        -*)           erro_uso "opção desconhecida: $1" ;;
        *)            break ;;
    esac
done

inteiro_pos "$CICLO_MIN" || erro_uso "--ciclo precisa de um inteiro >= 1 (minutos). Recebi: '$CICLO_MIN'"
inteiro_pos "$LIMITE_MIN" || erro_uso "--limite precisa de um inteiro >= 1 (minutos). Recebi: '$LIMITE_MIN'"
CICLO_MIN=$((10#$CICLO_MIN))
LIMITE_MIN=$((10#$LIMITE_MIN))

[ $# -ge 4 ] || erro_uso "faltam argumentos: <nome> <pid_windows> <log> <pasta_saida> [filtro]"
[ $# -le 5 ] || erro_uso "argumentos demais. As opções vêm antes dos argumentos."

NOME="$1"
PID_WIN="$2"
LOG="$(absoluto "$3")"
PASTA="$(absoluto "$4")"
FILTRO="${5:-.}"

[[ "$NOME" =~ ^[A-Za-z0-9._-]+$ ]] || erro_uso "nome inválido: '$NOME'. Use letras, números, '.', '-' e '_'."
[[ "$PID_WIN" =~ ^[0-9]+$ ]] || erro_uso "PID inválido: '$PID_WIN'. Use o PID numérico do Windows."

# O projeto: --projeto, ou a raiz git da pasta atual, ou a pasta atual.
if [ -n "$PROJETO" ]; then
    PROJETO="$(absoluto "$PROJETO")"
    [ -d "$PROJETO" ] || erro_uso "a pasta do projeto não existe: $PROJETO"
    PROJETO="$(cd "$PROJETO" && pwd)"
else
    RAIZ=$(git rev-parse --show-toplevel 2>/dev/null)
    if [ -n "$RAIZ" ]; then PROJETO="$(cygpath -u "$RAIZ")"; else PROJETO="$(pwd)"; fi
fi

# CONFIG guarda o que o dono do projeto escreve (prompts, permitidas.txt).
# DIR guarda o estado de cada execução. Os dois são a mesma pasta por padrão.
CONFIG="$PROJETO/.claude/vigia"
DIR="${VIGIA_DIR:-$CONFIG}"
DIR="$(absoluto "$DIR")"

# O ciclo em segundos. VIGIA_CICLO_SEG (teste) sobrepõe tudo.
# VIGIA_CICLO é o nome antigo dessa variável. Ele continua valendo.
CICLO_TESTE="${VIGIA_CICLO_SEG:-${VIGIA_CICLO:-}}"
if [ -n "$CICLO_TESTE" ]; then
    inteiro_pos "$CICLO_TESTE" || erro_uso "VIGIA_CICLO_SEG precisa de um inteiro >= 1 (segundos). Recebi: '$CICLO_TESTE'"
    CICLO_SEG=$((10#$CICLO_TESTE))
else
    CICLO_SEG=$((CICLO_MIN * 60))
fi
if [ -n "${VIGIA_LIMITE_SEG:-}" ]; then
    inteiro_pos "$VIGIA_LIMITE_SEG" || erro_uso "VIGIA_LIMITE_SEG precisa de um inteiro >= 1 (segundos)"
    LIMITE_PEDIDO_SEG=$((10#$VIGIA_LIMITE_SEG))
else
    LIMITE_PEDIDO_SEG=$((LIMITE_MIN * 60))
fi

PROMPTS_GENERICOS="$AQUI/prompts"
VLOG="$DIR/vigia.log"
EXITCODE="$DIR/$NOME.exitcode"
TRAVA="$DIR/$NOME.chamado"
ESTADO="$DIR/$NOME.estado"
SEG_PID="$DIR/$NOME.segurador.pid"
CICLO_ARQ="$DIR/$NOME.ciclo"
COPIA="$DIR/$NOME.copia.log"
ERROS="${VIGIA_ERROS:-Traceback|Error|Exception|out of memory|Killed}"

mkdir -p "$DIR" || erro_uso "não consegui criar a pasta de estado: $DIR"

agora() { date '+%Y-%m-%d %H:%M:%S'; }

# Grava uma linha no vigia.log: data, nome, PID, estado, minutos sem progresso.
registra() {
    local estado="$1" min="${2:-0}" nota="${3:-}"
    printf '%s | %s | pid %s | %s | sem progresso %s min%s\n' \
        "$(agora)" "$NOME" "$PID_WIN" "$estado" "$min" "${nota:+ | $nota}" >> "$VLOG"
}

# Texto do ciclo e do limite, para o vigia.log.
desc_ciclo() {
    if [ -n "$CICLO_TESTE" ]; then
        printf 'ciclo %s s (VIGIA_CICLO_SEG), limite %s s' "$CICLO_SEG" "$LIMITE_SEG"
    else
        printf 'ciclo %s min, limite %s min' "$CICLO_MIN" "$((LIMITE_SEG / 60))"
    fi
}

# O limite nunca fica abaixo de 2 x ciclo. Sem isso, um ciclo longo
# acusaria "travado" antes de o processo ter chance de mostrar progresso.
ajusta_limite() {
    local min="${1:-0}"
    if [ "$LIMITE_PEDIDO_SEG" -lt $((2 * CICLO_SEG)) ]; then
        LIMITE_SEG=$((2 * CICLO_SEG))
        registra "rodando" "$min" "limite pedido ($((LIMITE_PEDIDO_SEG / 60)) min) menor que 2 x ciclo; uso $((LIMITE_SEG / 60)) min ($LIMITE_SEG s)"
    else
        LIMITE_SEG=$LIMITE_PEDIDO_SEG
    fi
}

# Lê o arquivo <nome>.ciclo. Um inteiro >= 1 nele vira o novo ciclo, em minutos.
CICLO_INVALIDO=""
le_ciclo_arquivo() {
    local min="$1" v
    [ -f "$CICLO_ARQ" ] || return 0
    v=$(tr -d ' \t\r\n' < "$CICLO_ARQ" 2>/dev/null)
    if inteiro_pos "$v"; then
        v=$((10#$v))
        CICLO_INVALIDO=""
        [ "$v" = "$CICLO_MIN" ] && return 0
        local nota="ciclo trocado pelo arquivo $NOME.ciclo: $CICLO_MIN -> $v min"
        CICLO_MIN=$v
        if [ -n "$CICLO_TESTE" ]; then
            nota="$nota (VIGIA_CICLO_SEG sobrepõe: a espera continua $CICLO_SEG s)"
        else
            CICLO_SEG=$((CICLO_MIN * 60))
        fi
        registra "rodando" "$min" "$nota"
        ajusta_limite "$min"
    elif [ "$v" != "$CICLO_INVALIDO" ]; then
        CICLO_INVALIDO="$v"
        registra "rodando" "$min" "arquivo $NOME.ciclo inválido ('$v'); mantenho o ciclo de $CICLO_MIN min"
    fi
}

# O log pode ter bytes NUL: dois processos escrevem nele com offsets próprios.
# Se o log some (ex.: a pasta temporária da sessão foi limpa), uso a cópia.
log_limpo() {
    if [ -f "$LOG" ]; then tr -d '\000' < "$LOG"; else tr -d '\000' < "$COPIA"; fi 2>/dev/null
}
# Guarda uma cópia do log a cada ciclo.
copia_log() { [ -f "$LOG" ] && cp -f "$LOG" "$COPIA" 2>/dev/null; return 0; }

# Confere se o PID existe e se ainda é o mesmo programa.
vivo() {
    local linha
    linha=$(tasklist //FI "PID eq $PID_WIN" //NH //FO CSV 2>/dev/null | tr -d '\r' | grep -F "\"$PID_WIN\"")
    [ -n "$linha" ] || return 1
    [ -z "${IMAGEM:-}" ] && return 0
    [ "$(printf '%s' "$linha" | cut -d, -f1 | tr -d '"')" = "$IMAGEM" ]
}

# Lê o código de saída que o segurador gravou. Vazio se não houver.
le_codigo() { [ -s "$EXITCODE" ] && tr -d '\r\n ' < "$EXITCODE"; }

# Lança o segurador em PowerShell. Ele guarda o código de saída do processo.
# O segurador só guarda o código se abrir o handle com o processo vivo.
# Por isso o vigia lança o segurador o mais cedo possível e não espera nele.
SEG_LANCADO=0
SEG_BPID=""
lanca_segurador() {
    rm -f "$EXITCODE.err"
    powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass \
        -File "$(cygpath -w "$AQUI/segurador.ps1")" \
        -Id "$PID_WIN" -Saida "$(cygpath -w "$EXITCODE")" > /dev/null 2>&1 &
    SEG_BPID=$!
    SEG_LANCADO=1
}

# Registra o PID do segurador no vigia.log. O arquivo /proc/<pid>/winpid
# pode demorar a aparecer: tento por até 3 s. Se o segurador já saiu
# (o processo vigiado morreu), o arquivo não existe mais.
registra_segurador() {
    local wpid="" i
    for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
        wpid=$(cat "/proc/$SEG_BPID/winpid" 2>/dev/null) && [ -n "$wpid" ] && break
        wpid=""
        sleep 0.2
    done
    echo "$SEG_BPID ${wpid:-?}" > "$SEG_PID"
    if [ -n "$wpid" ]; then
        registra "rodando" 0 "segurador lançado: pid bash $SEG_BPID, pid windows $wpid"
    else
        registra "rodando" 0 "segurador lançado: pid bash $SEG_BPID, pid windows ? (o segurador já tinha saído; o processo vigiado pode ter terminado)"
    fi
}

# Diz por que o código de saída é desconhecido. Usa o .err do segurador.
causa_sem_codigo() {
    local err="$EXITCODE.err" l
    if [ "$SEG_LANCADO" = 0 ] && [ ! -s "$EXITCODE" ]; then
        printf 'o processo já tinha terminado antes de o vigia começar; o vigia não pôde guardar o código'
    elif [ -s "$err" ] && grep -aq 'sem handle' "$err"; then
        printf 'o processo terminou antes de o segurador abrir o handle; o vigia não pôde guardar o código'
    elif [ -s "$err" ]; then
        l=$(tr -d '\000\r' < "$err" | tail -n 1)
        printf 'o segurador não leu o código (%s)' "$l"
    else
        printf 'o segurador não gravou o código de saída'
    fi
}

# O prompt do caso: VIGIA_PROMPTS, depois o do projeto, depois o genérico.
arquivo_prompt() {
    local caso="$1" d
    for d in "${VIGIA_PROMPTS:-}" "$CONFIG/prompts" "$PROMPTS_GENERICOS"; do
        [ -n "$d" ] && [ -f "$d/$caso.md" ] && { printf '%s' "$d/$caso.md"; return 0; }
    done
    return 1
}

# Acha um Python que funciona. VIGIA_PYTHON vence o PATH.
acha_python() {
    local c p
    for c in "${VIGIA_PYTHON:-}" python python3; do
        [ -n "$c" ] || continue
        p=$(command -v "$c" 2>/dev/null) || continue
        # O "python" da Microsoft Store é só um atalho. Ele não roda código.
        "$p" -c 'import sys' > /dev/null 2>&1 && { printf '%s' "$p"; return 0; }
    done
    return 1
}

# Acha o executável do Claude. VIGIA_CLAUDE vence o PATH.
acha_claude() {
    local c
    for c in "${VIGIA_CLAUDE:-}" claude "$HOME/.local/bin/claude.exe"; do
        [ -n "$c" ] || continue
        command -v "$c" 2>/dev/null && return 0
    done
    return 1
}

# Escolhe a fonte da autenticação do claude -p e grava em AUTH_FONTE:
# "ambiente", "arquivo" ou "login". AUTH_DESC tem o texto para o vigia.log.
# Esta função não guarda o token em variável nenhuma. Quem lê o token é o
# subshell da chamada (le_token), para o token não ficar no ambiente do vigia.
autentica_claude() {
    if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
        AUTH_FONTE="ambiente"
        AUTH_DESC="token do ambiente"
    elif [ -f "$TOKEN_ARQ" ] && [ -r "$TOKEN_ARQ" ] && [ -n "$(le_token)" ]; then
        AUTH_FONTE="arquivo"
        AUTH_DESC="token do arquivo $(cygpath -w "$TOKEN_ARQ")"
    elif [ -e "$TOKEN_ARQ" ]; then
        AUTH_FONTE="login"
        AUTH_DESC="login interativo (o arquivo $(cygpath -w "$TOKEN_ARQ") está vazio ou ilegível)"
    else
        AUTH_FONTE="login"
        AUTH_DESC="login interativo"
    fi
}

# Imprime o token do arquivo sem \r, \n e espaços. Só o subshell da chamada
# guarda o resultado.
le_token() { tr -d ' \t\r\n' < "$TOKEN_ARQ" 2>/dev/null; }

# Modo --so-avisar: imprime o resumo do caso e sai com o código do caso.
avisa() {
    local caso="$1" codigo="$2" min="$3" saida
    case "$caso" in
        sucesso) saida=0 ;;
        falha)   saida=10 ;;
        sem-codigo) saida=12 ;;
        *)       saida=11 ;;
    esac
    registra "avisou" "$min" "caso $caso; saída $saida (--so-avisar)"
    echo "VIGIA: caso $caso"
    echo "Processo: $NOME (PID do Windows $PID_WIN)"
    echo "Código de saída: ${codigo:-não terminou}"
    echo "Minutos sem progresso: $min"
    echo "Log: $(cygpath -w "$LOG")"
    echo "Pasta de saída: $(cygpath -w "$PASTA")"
    echo "Pasta de estado do vigia: $(cygpath -w "$DIR")"
    echo "Filtro: $FILTRO"
    echo
    echo "Últimas 30 linhas deste processo (pelo filtro):"
    echo "-----"
    log_limpo | grep -aE "$FILTRO" | tail -n 30
    echo "-----"
    exit "$saida"
}

# Age uma única vez e encerra o vigia.
age() {
    local caso="$1" codigo="$2" min="$3"
    # A trava garante uma ação só. noclobber cria o arquivo de forma atômica.
    if ! ( set -o noclobber; echo "$(agora) $caso" > "$TRAVA" ) 2>/dev/null; then
        registra "encerrou" "$min" "trava $NOME.chamado já existe; não ajo de novo"
        [ "$SO_AVISAR" = 1 ] && echo "VIGIA: a trava $(cygpath -w "$TRAVA") já existe. O caso já foi tratado."
        exit 3
    fi
    [ "$SO_AVISAR" = 1 ] && avisa "$caso" "$codigo" "$min"

    local data saida prompt modelo autor email
    data=$(date '+%Y%m%d-%H%M%S')
    saida="$DIR/claude-$NOME-$caso-$data.log"
    prompt="$DIR/claude-$NOME-$caso-$data.prompt.md"
    autor=$(git -C "$PROJETO" log -1 --format=%an 2>/dev/null)
    email=$(git -C "$PROJETO" log -1 --format=%ae 2>/dev/null)

    local relatorio
    case "$caso" in
        sucesso) relatorio="$DIR/resultado-$NOME.md" ;;
        *)       relatorio="$DIR/relatorio-$caso-$NOME.md" ;;
    esac

    if ! modelo=$(arquivo_prompt "$caso"); then
        registra "encerrou" "$min" "sem prompt para o caso $caso; Claude não chamado"
        exit 2
    fi

    # Lista restrita de ferramentas. Nada de --dangerously-skip-permissions.
    # Cada regra vai como um argumento separado. Uma lista só, separada por
    # vírgula, quebra nas regras que têm espaço ou aspas.
    local permitidas=(
        Read Grep Glob Edit Write
        "Bash(git status:*)" "Bash(git add:*)" "Bash(git log:*)" "Bash(git diff:*)" "Bash(git show:*)"
        "Bash(git commit:*)"
        "Bash(tail:*)" "Bash(head:*)" "Bash(ls:*)" "Bash(wc:*)"
        "Bash(tasklist:*)" "Bash(nvidia-smi:*)"
    )
    [ -n "$autor" ] && permitidas+=("Bash(git -c user.name=\"$autor\" -c user.email=$email commit:*)")
    # Regras extras do projeto: uma por linha. Linhas vazias e com # são ignoradas.
    local extras=0 linha
    if [ -f "$CONFIG/permitidas.txt" ]; then
        while IFS= read -r linha || [ -n "$linha" ]; do
            linha="${linha%$'\r'}"
            linha="${linha#"${linha%%[![:space:]]*}"}"
            linha="${linha%"${linha##*[![:space:]]}"}"
            [ -z "$linha" ] && continue
            [ "${linha:0:1}" = "#" ] && continue
            permitidas+=("$linha")
            extras=$((extras + 1))
        done < "$CONFIG/permitidas.txt"
    fi
    # Regras de bloqueio vencem as de permissão.
    local proibidas=(
        "Bash(git push:*)" "Bash(taskkill:*)" "Bash(kill:*)" "Bash(pkill:*)" "Bash(wmic:*)"
        "Bash(powershell:*)" "Bash(powershell.exe:*)" "Bash(pwsh:*)" PowerShell
        "Bash(rm:*)" "Bash(git reset:*)" "Bash(git checkout:*)" "Bash(git rebase:*)"
    )

    # O prompt = o arquivo do caso + os dados deste caso.
    {
        cat "$modelo"
        echo
        echo "## Dados do caso (gerados pelo vigia)"
        echo
        echo "- Processo: \`$NOME\`"
        echo "- PID do Windows: $PID_WIN"
        echo "- Projeto: \`$(cygpath -w "$PROJETO")\`"
        echo "- Log: \`$LOG\` (caminho do Windows: \`$(cygpath -w "$LOG")\`)"
        echo "- Cópia do log feita pelo vigia: \`$(cygpath -w "$COPIA")\`"
        echo "- Pasta de saída: \`$(cygpath -w "$PASTA")\`"
        echo "- Filtro das linhas deste processo no log: \`$FILTRO\`"
        echo "- Código de saída: ${codigo:-não terminou}"
        echo "- Minutos sem progresso: $min"
        if [ -n "$autor" ]; then
            echo "- Autor do último commit: \`$autor <$email>\`"
            echo "- Comando de commit: \`git -c user.name=\"$autor\" -c user.email=$email commit ...\`"
        else
            echo "- Autor do último commit: o projeto não tem git ou não tem commits. Não faça commit."
        fi
        echo "- Pasta de estado do vigia: \`$(cygpath -w "$DIR")\`"
        echo "- Grave o relatório deste caso em: \`$(cygpath -w "$relatorio")\`"
        echo "- Prompt usado: \`$(cygpath -w "$modelo")\`"
        echo "- Regras extras de permissão (permitidas.txt): $extras"
        echo
        echo "Atenção: o log pode ser compartilhado com outro processo."
        echo "Use o filtro acima para separar as linhas deste processo."
        echo
        echo "### Últimas 30 linhas do log"
        echo
        echo '```'
        log_limpo | tail -n 30
        echo '```'
        echo
        echo "### Últimas 30 linhas deste processo (pelo filtro)"
        echo
        echo '```'
        log_limpo | grep -aE "$FILTRO" | tail -n 30
        echo '```'
    } > "$prompt"

    # O Claude Code trata .claude/ como pasta sensível. Sem pessoa por perto,
    # nenhuma regra libera Edit/Write ali. O juiz permissao.py (servidor MCP)
    # responde no lugar da pessoa: libera .claude/ menos as configurações.
    # Os pedidos fora da lista liberada também vão ao juiz, e ele nega.
    local mcp="$DIR/$NOME.mcp.json" py
    py=$(acha_python) || py="python"
    printf '{"mcpServers":{"vigia":{"command":"%s","args":["%s","--projeto","%s","--estado","%s"]}}}\n' \
        "$(cygpath -m "$py")" \
        "$(cygpath -m "$AQUI/permissao.py")" \
        "$(cygpath -m "$PROJETO")" \
        "$(cygpath -m "$DIR")" > "$mcp"

    if [ "${VIGIA_SEM_CLAUDE:-0}" = 1 ]; then
        registra "encerrou" "$min" "teste: caso $caso, Claude não chamado; prompt em $(basename "$prompt")"
        exit 0
    fi

    local claude_bin
    if ! claude_bin=$(acha_claude); then
        registra "encerrou" "$min" "não achei o executável do Claude; defina VIGIA_CLAUDE"
        exit 2
    fi

    # Pastas fora do projeto que o Claude precisa ler: a do log, a de saída
    # e a de estado.
    local dirs=() d
    for d in "$(dirname "$LOG")" "$PASTA" "$DIR"; do
        case "$d/" in "$PROJETO"/*) continue ;; esac
        [ -d "$d" ] && dirs+=(--add-dir "$(cygpath -w "$d")")
    done

    # O autor também vai por variável de ambiente, como reserva.
    if [ -n "$autor" ]; then
        export GIT_AUTHOR_NAME="$autor" GIT_AUTHOR_EMAIL="$email"
        export GIT_COMMITTER_NAME="$autor" GIT_COMMITTER_EMAIL="$email"
    fi

    autentica_claude
    registra "chamou-claude" "$min" "caso $caso; prompt $(cygpath -w "$modelo"); saída em $(basename "$saida"); autenticação: $AUTH_DESC"
    (
        cd "$PROJETO" || exit 1
        # O token do arquivo vale só neste subshell. Uma variável global
        # trocaria a autenticação das sessões interativas do Claude Code.
        case "$AUTH_FONTE" in
            arquivo) CLAUDE_CODE_OAUTH_TOKEN="$(le_token)"; export CLAUDE_CODE_OAUTH_TOKEN ;;
            login)   unset CLAUDE_CODE_OAUTH_TOKEN ;;
        esac
        # --setting-sources project: ignora as configurações de usuário e local.
        # Assim nenhuma permissão antiga (taskkill, git push) vale aqui.
        timeout 7200 "$claude_bin" -p \
            --model opus \
            --permission-mode manual \
            --permission-prompts host \
            --permission-prompt-tool mcp__vigia__aprovar \
            --mcp-config "$(cygpath -m "$mcp")" \
            --strict-mcp-config \
            --setting-sources project \
            "${dirs[@]}" \
            --allowedTools "${permitidas[@]}" \
            --disallowedTools "${proibidas[@]}" \
            --output-format text \
            < "$prompt" > "$saida" 2>&1
        echo "[vigia] código de saída do claude: $?" >> "$saida"
    )

    # Reserva: se o Claude não gravou o relatório do caso, o vigia grava a
    # resposta final dele nesse arquivo.
    local extra=""
    if [ ! -s "$relatorio" ]; then
        {
            echo "<!-- Gravado pelo vigia a partir da resposta do Claude ($(basename "$saida")). -->"
            grep -v '^Warning: this sign-in ends' "$saida"
        } > "$relatorio"
        extra="; o vigia gravou $(basename "$relatorio") com a resposta do Claude"
    fi
    registra "encerrou" "$min" "Claude terminou; veja $(basename "$saida")$extra"
    exit 0
}

# ---------- início ----------

if [ -e "$TRAVA" ]; then
    registra "encerrou" 0 "trava $NOME.chamado já existe; o caso já foi tratado"
    [ "$SO_AVISAR" = 1 ] && echo "VIGIA: a trava $(cygpath -w "$TRAVA") já existe. O caso já foi tratado. Apague a trava para vigiar de novo."
    exit 3
fi

# Limpeza automática. Ao sair, apaga os arquivos que só servem com o job vivo.
# A trava (.chamado), o log e os relatórios ficam para consulta.
trap 'rm -f "$CICLO_ARQ" "$ESTADO" "$SEG_PID" "$EXITCODE.err" "$EXITCODE.tmp"' EXIT

# Ao iniciar, apaga o estado de jobs antigos. Um job conta como antigo quando
# nenhum arquivo dele mudou há VIGIA_RETENCAO_DIAS dias (padrão 3).
# Job vivo grava a cópia do log a cada ciclo, então nunca entra aqui.
poda_estado() {
    local dias="${VIGIA_RETENCAO_DIAS:-3}" f nome
    case "$dias" in ''|*[!0-9]*) dias=3 ;; esac
    for f in "$DIR"/*.chamado "$DIR"/*.exitcode "$DIR"/*.copia.log; do
        [ -e "$f" ] || continue
        nome=$(basename "$f"); nome="${nome%%.*}"
        [ "$nome" = "$NOME" ] && continue
        # Algum arquivo do job mudou dentro do prazo? Então mantém.
        if [ -n "$(find "$DIR" -maxdepth 1 -name "$nome.*" -mtime -"$dias" -print -quit 2>/dev/null)" ]; then continue; fi
        find "$DIR" -maxdepth 1 -name "$nome.*" -delete 2>/dev/null
        find "$DIR" -maxdepth 1 \( -name "relatorio-$nome*" -o -name "resultado-$nome*" \) -mtime +"$dias" -delete 2>/dev/null
        registra "podou" 0 "estado antigo do job $nome apagado (sem mudança há $dias dias)"
    done
}
poda_estado

ajusta_limite 0
# O arquivo <nome>.ciclo começa com o ciclo atual. Quem quiser trocar, edita o número.
echo "$CICLO_MIN" > "$CICLO_ARQ"
registra "rodando" 0 "início; projeto $(cygpath -w "$PROJETO"); $(desc_ciclo); modo $([ "$SO_AVISAR" = 1 ] && echo so-avisar || echo padrao)"

# Guarda o nome do programa para detectar reuso do PID.
IMAGEM=$(tasklist //FI "PID eq $PID_WIN" //NH //FO CSV 2>/dev/null | tr -d '\r' | grep -F "\"$PID_WIN\"" | head -n 1 | cut -d, -f1 | tr -d '"')

# Lança o segurador já, antes de qualquer outra coisa lenta. Só se o
# processo está vivo e ainda não há código gravado.
if [ -n "$IMAGEM" ] && [ ! -s "$EXITCODE" ]; then
    lanca_segurador
fi

# Na primeira execução, a pasta de estado ganha um .gitignore.
# Ele ignora os arquivos de execução. prompts/ e permitidas.txt ficam no git.
if [ ! -e "$DIR/.gitignore" ]; then
    cat > "$DIR/.gitignore" <<'EOF'
# Arquivos de execução do vigia. Não vão para o git.
# prompts/ e permitidas.txt são configuração do projeto: eles ficam no git.
*.log
*.exitcode
*.exitcode.err
*.exitcode.tmp
*.chamado
*.estado
*.segurador.pid
*.ciclo
*.prompt.md
*.mcp.json
resultado-*.md
relatorio-*.md
EOF
fi

# O modo padrão precisa do Claude. Sem ele, o vigia não serve: avisa já.
if [ "$SO_AVISAR" = 0 ] && [ "${VIGIA_SEM_CLAUDE:-0}" != 1 ]; then
    if ! acha_claude > /dev/null; then
        [ -n "$SEG_BPID" ] && kill "$SEG_BPID" 2>/dev/null
        erro_uso "não achei o executável do Claude. Defina VIGIA_CLAUDE ou use --so-avisar."
    fi
    if ! acha_python > /dev/null; then
        [ -n "$SEG_BPID" ] && kill "$SEG_BPID" 2>/dev/null
        erro_uso "não achei um Python que funcione. Defina VIGIA_PYTHON."
    fi
fi

if [ "$SEG_LANCADO" = 1 ]; then
    registra_segurador
elif [ -z "$IMAGEM" ]; then
    registra "rodando" 0 "o processo já terminou antes do vigia; vou direto para a checagem final"
fi

# O progresso começa a contar agora.
ULTIMO=$(date +%s)
HASH=$(log_limpo | grep -aE "$FILTRO" | md5sum | cut -d' ' -f1)
printf 'ultimo=%s\nhash=%s\n' "$ULTIMO" "$HASH" > "$ESTADO"

while true; do
    AGORA=$(date +%s)
    copia_log

    # 1. O progresso: as linhas deste processo mudaram, ou a pasta tem arquivo novo.
    NOVO_HASH=$(log_limpo | grep -aE "$FILTRO" | md5sum | cut -d' ' -f1)
    ARQ_NOVO=$(find "$PASTA" -type f -newermt "@$ULTIMO" -print -quit 2>/dev/null)
    if [ "$NOVO_HASH" != "$HASH" ] || [ -n "$ARQ_NOVO" ]; then
        ULTIMO=$AGORA
        HASH=$NOVO_HASH
        printf 'ultimo=%s\nhash=%s\n' "$ULTIMO" "$HASH" > "$ESTADO"
    fi
    PARADO_SEG=$((AGORA - ULTIMO))
    MIN=$((PARADO_SEG / 60))

    # 2. O processo terminou? O código do segurador vale mais que o tasklist.
    CODIGO=$(le_codigo)
    TERMINOU=0
    if [ -n "$CODIGO" ] && [ "$CODIGO" != "desconhecido" ]; then
        TERMINOU=1
    elif ! vivo; then
        TERMINOU=1
        # O segurador pode levar alguns segundos para gravar o código.
        # Sem segurador (processo já morto no início), não há o que esperar.
        for _ in 1 2 3 4 5 6; do
            CODIGO=$(le_codigo)
            [ -n "$CODIGO" ] && break
            [ "$SEG_LANCADO" = 1 ] || break
            sleep 5
        done
    fi

    if [ "$TERMINOU" = 1 ]; then
        # O log é lido inteiro: num log compartilhado, as linhas deste
        # processo podem ficar no meio do arquivo, não no fim.
        ERRO_LOG=$(log_limpo | grep -aE "$ERROS" | head -n 5)
        if [ -z "$CODIGO" ] || [ "$CODIGO" = "desconhecido" ]; then
            if [ -n "$ERRO_LOG" ]; then
                registra "falha" "$MIN" "código desconhecido; o log mostra erro"
                age falha "desconhecido" "$MIN"
            else
                registra "sem-codigo" "$MIN" "$(causa_sem_codigo); o log não mostra erro"
                age sem-codigo "desconhecido" "$MIN"
            fi
        elif [ "$CODIGO" = 0 ] && [ -z "$ERRO_LOG" ]; then
            registra "sucesso" "$MIN" "código 0"
            age sucesso "$CODIGO" "$MIN"
        else
            registra "falha" "$MIN" "código $CODIGO${ERRO_LOG:+; o log mostra erro}"
            age falha "$CODIGO" "$MIN"
        fi
    fi

    # 3. Vivo, mas sem progresso há mais que o limite: travado.
    if [ "$PARADO_SEG" -ge "$LIMITE_SEG" ]; then
        registra "travado" "$MIN" "sem progresso há $PARADO_SEG s"
        age travado "" "$MIN"
    fi

    # 4. Ajuste ao vivo do ciclo, pelo arquivo <nome>.ciclo.
    le_ciclo_arquivo "$MIN"

    registra "rodando" "$MIN" "$(desc_ciclo)"
    sleep "$CICLO_SEG"
done
