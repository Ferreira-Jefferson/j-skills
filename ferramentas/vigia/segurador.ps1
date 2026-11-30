# Segurador: guarda o código de saída de um processo que não é filho do vigia.
# Uso: powershell -NoProfile -File segurador.ps1 -Id <pid> -Saida <arquivo>
# O segurador abre um handle do processo enquanto ele está vivo.
# Com o handle aberto, o Windows guarda o código de saída para nós.
# O segurador só observa. Ele nunca mata nem reinicia o processo.
param([int]$Id, [string]$Saida)

$tmp = "$Saida.tmp"
$err = "$Saida.err"

function Grava([string]$valor) {
    # Grava num arquivo temporário e depois renomeia.
    # Assim o vigia nunca lê um arquivo pela metade.
    Set-Content -Path $tmp -Value $valor -Encoding ascii
    Move-Item -Force $tmp $Saida
}

try {
    $p = Get-Process -Id $Id -ErrorAction Stop
    # Ler .Handle abre o handle. Sem isso, ExitCode pode vir vazio.
    $null = $p.Handle
    "$(Get-Date -Format s) handle aberto para o PID $Id ($($p.ProcessName))" | Set-Content -Path $err -Encoding utf8
} catch {
    # O processo já não existe, ou o Windows negou o handle.
    "$(Get-Date -Format s) sem handle para o PID ${Id}: $_" | Set-Content -Path $err -Encoding utf8
    Grava 'desconhecido'
    exit 1
}

try {
    $p.WaitForExit()
    $codigo = $p.ExitCode
} catch {
    "$(Get-Date -Format s) erro na espera: $_" | Add-Content -Path $err -Encoding utf8
    $codigo = $null
}
if ($null -eq $codigo) { $codigo = 'desconhecido' }
"$(Get-Date -Format s) processo terminou, código $codigo" | Add-Content -Path $err -Encoding utf8
Grava "$codigo"
