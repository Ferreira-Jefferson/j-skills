# Lançador do vigia, para o Agendador de Tarefas do Windows.
# O Agendador roda o vigia fora da sessão do Claude Code.
# Assim o vigia não morre quando a sessão fecha.
#
# Com -Agendar: o script registra a tarefa \vigia\<projeto>-<nome> e a inicia.
#   A tarefa roda este mesmo script sem -Agendar, com a janela oculta.
# Sem -Agendar: o script roda o vigia no modo padrão e espera ele terminar.
#   A tarefa fica "Em execução" até lá.
#
# Exemplo:
#   pwsh -NoProfile -File lancar.ps1 -Agendar -Projeto C:\proj -Nome treino -Id 12345 `
#       -Log C:\proj\logs\treino.log -Pasta C:\proj\saida -Ciclo 10
#
# -Ciclo e -Limite são minutos. 0 = o padrão do vigia (10 e 60).
param(
    [Parameter(Mandatory = $true)][string]$Projeto,
    [Parameter(Mandatory = $true)][string]$Nome,
    [Parameter(Mandatory = $true)][string]$Id,
    [Parameter(Mandatory = $true)][string]$Log,
    [Parameter(Mandatory = $true)][string]$Pasta,
    [string]$Filtro = '.',
    [int]$Ciclo = 0,
    [int]$Limite = 0,
    [switch]$Agendar
)
$ErrorActionPreference = 'Stop'

$bash = 'C:\Program Files\Git\bin\bash.exe'
$vigia = Join-Path $PSScriptRoot 'vigia.sh'

# Aspas simples do bash: uma ' dentro do valor vira '\''.
function Aspas([string]$s) { "'" + ($s -replace "'", "'\''") + "'" }
# O Git Bash aceita C:/... com barras normais.
function Barras([string]$p) { $p.Replace('\', '/') }

$Projeto = (Resolve-Path -LiteralPath $Projeto).Path
$estado = if ($env:VIGIA_DIR) { $env:VIGIA_DIR } else { Join-Path $Projeto '.claude\vigia' }
New-Item -ItemType Directory -Force -Path $estado | Out-Null

if ($Agendar) {
    # A tarefa roda o pwsh, se ele existe. Senão, o Windows PowerShell.
    $cmdPwsh = Get-Command pwsh -ErrorAction SilentlyContinue
    $exe = if ($cmdPwsh) { $cmdPwsh.Source } else { 'powershell.exe' }
    # Cada valor vai entre aspas duplas. Uma " dentro do valor vira \".
    function Arg([string]$s) { '"' + ($s -replace '"', '\"') + '"' }
    $partes = @(
        '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass',
        '-File', (Arg $PSCommandPath),
        '-Projeto', (Arg $Projeto), '-Nome', (Arg $Nome), '-Id', (Arg $Id),
        '-Log', (Arg $Log), '-Pasta', (Arg $Pasta), '-Filtro', (Arg $Filtro),
        '-Ciclo', $Ciclo, '-Limite', $Limite
    )
    $tarefa = '{0}-{1}' -f (Split-Path $Projeto -Leaf), $Nome
    $acao = New-ScheduledTaskAction -Execute $exe -Argument ($partes -join ' ') -WorkingDirectory $Projeto
    # Sem limite de tempo: o padrão do Agendador (72 h) mataria um vigia longo.
    $config = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskPath '\vigia\' -TaskName $tarefa -Action $acao -Settings $config `
        -Description "Vigia do processo $Nome (PID $Id) em $Projeto" -Force | Out-Null
    Start-ScheduledTask -TaskPath '\vigia\' -TaskName $tarefa
    Write-Output "Tarefa \vigia\$tarefa registrada e iniciada."
    Write-Output "Estado: $(Join-Path $estado 'vigia.log')"
    # A tarefa roda como este usuário. No bash dela, $HOME vem do USERPROFILE.
    # Assim o vigia acha o token no mesmo caminho padrão. Esta checagem só
    # confere se o arquivo existe. Ela não lê o token.
    $tokenArq = Join-Path $env:USERPROFILE '.claude-tools\vigia\oauth-token'
    if (Test-Path -LiteralPath $tokenArq -PathType Leaf) {
        Write-Output "Autenticação do claude -p: token do arquivo $tokenArq"
    } else {
        Write-Output "Aviso: $tokenArq não existe. O claude -p vai usar o login interativo, que expira."
        Write-Output "Crie o token com 'claude setup-token' e grave-o nesse arquivo. Veja o README do vigia."
    }
    Write-Output "Para apagar a tarefa depois: Unregister-ScheduledTask -TaskPath '\vigia\' -TaskName '$tarefa' -Confirm:`$false"
    exit 0
}

$opcoes = @()
if ($Ciclo -gt 0) { $opcoes += "--ciclo $Ciclo" }
if ($Limite -gt 0) { $opcoes += "--limite $Limite" }
$nohup = Barras (Join-Path $estado "$Nome.nohup.log")
$cmd = "nohup bash $(Aspas (Barras $vigia)) $($opcoes -join ' ') --projeto $(Aspas (Barras $Projeto)) " +
       "$(Aspas $Nome) $(Aspas $Id) $(Aspas $Log) $(Aspas $Pasta) $(Aspas $Filtro) > $(Aspas $nohup) 2>&1"
& $bash -c $cmd
exit $LASTEXITCODE
