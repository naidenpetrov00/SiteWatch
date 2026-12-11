#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
environment_file="${repository_root}/.env.production"
compose_file="${repository_root}/compose.production.yaml"
borg_environment_file="/etc/sitewatch/backup/borg.env"
healthchecks_ping_file="/etc/sitewatch/backup/healthchecks-ping-url"
sitewatch_volume="/mnt/HC_Volume_107250753"
sitewatch_data_root="${sitewatch_volume}/sitewatch"
compose=(docker compose --env-file "${environment_file}" --file "${compose_file}")
healthchecks_ping_url=""
azurite_staging=""
services_paused=false

usage() {
    echo "Usage: $0 [--scheduled | --with-azurite | --preview-retention | --preview-azurite-retention]" >&2
}

run_borg_retention() {
    local archive_kind="$1"
    local dry_run="$2"
    local -a prune_arguments=(
        --list
        --glob-archives "sitewatch-${archive_kind}-*"
        --keep-daily 7
        --keep-weekly 4
    )

    if [[ "${archive_kind}" == "database" ]]; then
        prune_arguments+=(--keep-monthly 6)
    fi

    if [[ "${dry_run}" == "true" ]]; then
        prune_arguments+=(--dry-run)
        echo "Previewing ${archive_kind} Borg retention; no remote archives will be changed."
    else
        echo "Pruning remote ${archive_kind} Borg archives."
    fi

    borg prune "${prune_arguments[@]}"
}

resume_services() {
    if ! "${compose[@]}" start azurite api; then
        echo "Could not restart the existing Azurite and API containers; check production immediately." >&2
        return 1
    fi

    services_paused=false
}

pause_for_paired_backup() {
    local service container_id azurite_container_id azurite_exit_code

    if ! mountpoint --quiet "${sitewatch_volume}" || [[ ! -d "${sitewatch_data_root}/azurite" ]]; then
        echo "The SiteWatch Volume and Azurite data directory must exist for a paired backup." >&2
        return 1
    fi

    for service in api azurite; do
        container_id="$("${compose[@]}" ps -q "${service}")" || return 1
        if [[ -z "${container_id}" ]] || [[ "$(docker inspect --format '{{.State.Running}}' "${container_id}")" != "true" ]]; then
            echo "The ${service} service must be running to take a paired backup." >&2
            return 1
        fi
        if [[ "${service}" == "azurite" ]]; then
            azurite_container_id="${container_id}"
        fi
    done
    azurite_staging="$(mktemp --directory "${sitewatch_data_root}/azurite-backup.XXXXXX")" || return 1

    services_paused=true
    "${compose[@]}" stop api || return 1
    "${compose[@]}" stop --timeout 60 azurite || return 1
    azurite_exit_code="$(docker inspect --format '{{.State.ExitCode}}' "${azurite_container_id}")" || return 1
    if [[ "${azurite_exit_code}" == "137" ]]; then
        echo "Azurite was killed before it shut down cleanly." >&2
        return 1
    fi
}

ping_healthchecks() {
    local event="$1"
    local ping_url="${healthchecks_ping_url%/}"

    case "${event}" in
        start)
            ping_url="${ping_url}/start"
            ;;
        success)
            ;;
        failure)
            ping_url="${ping_url}/fail"
            ;;
        *)
            echo "Unsupported Healthchecks.io event: ${event}" >&2
            return
            ;;
    esac

    if ! curl \
        --fail \
        --silent \
        --show-error \
        --max-time 10 \
        --retry 3 \
        --output /dev/null \
        "${ping_url}"; then
        echo "Unable to send the Healthchecks.io ${event} signal." >&2
    fi
}

finish_backup() {
    local exit_code=$?
    trap - EXIT

    if [[ "${services_paused}" == "true" ]] && ! resume_services; then
        exit_code=1
    fi

    if [[ -n "${azurite_staging}" ]]; then
        if ! rm --recursive --one-file-system -- "${azurite_staging}"; then
            echo "Could not remove the temporary backup copy at ${azurite_staging}." >&2
            exit_code=1
        fi
    fi

    if [[ -n "${healthchecks_ping_url}" ]]; then
        if [[ "${exit_code}" -eq 0 ]]; then
            ping_healthchecks success
        else
            ping_healthchecks failure
        fi
    fi

    exit "${exit_code}"
}

if [[ "$#" -gt 1 ]]; then
    usage
    exit 1
fi

include_azurite=false
preview_archive_kind=""
case "${1:-}" in
    "") ;;
    --scheduled)
        if [[ "$(TZ=Europe/Sofia date +%H)" == "03" ]]; then
            include_azurite=true
        else
            echo "Outside the 03:00–03:59 Europe/Sofia maintenance window; running a SQL-only catch-up backup."
        fi
        ;;
    --with-azurite)
        include_azurite=true
        ;;
    --preview-retention)
        preview_archive_kind="database"
        ;;
    --preview-azurite-retention)
        preview_archive_kind="azurite"
        ;;
    *)
        usage
        exit 1
        ;;
esac

if [[ ! -f "${borg_environment_file}" ]]; then
    echo "Borg environment file not found: ${borg_environment_file}" >&2
    exit 1
fi

# shellcheck disable=SC1091
source "${borg_environment_file}"

if [[ -n "${preview_archive_kind}" ]]; then
    run_borg_retention "${preview_archive_kind}" true
    exit
fi

if [[ ! -f "${environment_file}" ]]; then
    echo "Production environment file not found: ${environment_file}" >&2
    exit 1
fi

exec {backup_lock_fd}>/run/sitewatch-backup.lock
if ! flock --nonblock "${backup_lock_fd}"; then
    echo "Another SiteWatch backup is already running." >&2
    exit 1
fi

trap finish_backup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

if [[ -f "${healthchecks_ping_file}" ]]; then
    healthchecks_ping_url="$(<"${healthchecks_ping_file}")"

    if [[ -n "${healthchecks_ping_url}" ]]; then
        ping_healthchecks start
    else
        echo "Healthchecks.io ping file is empty; monitoring is disabled." >&2
    fi
else
    echo "Healthchecks.io monitoring is not configured; continuing without notifications."
fi

timestamp="$(date --utc +%Y%m%dT%H%M%SZ)"
backup_name="sitewatch_${timestamp}.bak"
container_backup_path="/var/opt/mssql/backups/${backup_name}"

paired_backup_failed=false
if [[ "${include_azurite}" == "true" ]] && ! pause_for_paired_backup; then
    if [[ "${services_paused}" == "true" ]]; then
        resume_services
    fi
    echo "Could not prepare the paired backup; continuing with the SQL-only backup." >&2
    include_azurite=false
    paired_backup_failed=true
fi

"${compose[@]}" \
    exec \
    --no-TTY \
    --env "SITEWATCH_BACKUP_PATH=${container_backup_path}" \
    database \
    bash -euo pipefail -c '
        export SQLCMDPASSWORD="${MSSQL_SA_PASSWORD}"
        query="BACKUP DATABASE [\$(DatabaseName)] TO DISK = N'\''\$(BackupPath)'\'' WITH COPY_ONLY, INIT, CHECKSUM, STOP_ON_ERROR, STATS = 10; RESTORE VERIFYONLY FROM DISK = N'\''\$(BackupPath)'\'' WITH CHECKSUM, STOP_ON_ERROR;"

        /opt/mssql-tools18/bin/sqlcmd \
            -S localhost \
            -U sa \
            -C \
            -b \
            -v DatabaseName="${MSSQL_DATABASE}" BackupPath="${SITEWATCH_BACKUP_PATH}" \
            -Q "${query}"

        backup_directory="/var/opt/mssql/backups"
        mapfile -t backups_to_delete < <(
            find "${backup_directory}" \
                -maxdepth 1 \
                -type f \
                -name "sitewatch_*.bak" \
                -printf "%f\n" \
                | sort --reverse \
                | tail --lines=+8
        )

        for backup_to_delete in "${backups_to_delete[@]}"; do
            rm -- "${backup_directory}/${backup_to_delete}"
            echo "Removed expired local backup: ${backup_to_delete}"
        done
    '

echo "Created and verified database backup: ${container_backup_path}"

if [[ "${include_azurite}" == "true" ]]; then
    if ! cp -a -- "${sitewatch_data_root}/azurite" "${azurite_staging}/"; then
        paired_backup_failed=true
    fi
    resume_services

    if [[ "${paired_backup_failed}" == "false" ]]; then
        if ! mkdir -- "${azurite_staging}/backups" ||
            ! ln -- "${sitewatch_data_root}/backups/${backup_name}" "${azurite_staging}/backups/${backup_name}"; then
            paired_backup_failed=true
        fi
    fi
fi

cd -- "${sitewatch_data_root}"
borg create \
    --stats \
    --compression lz4 \
    "::sitewatch-database-{now:%Y-%m-%dT%H-%M-%SZ}" \
    backups

echo "Created encrypted off-server Borg archive."

if [[ "${paired_backup_failed}" == "true" ]]; then
    echo "The SQL archive succeeded, but the paired Azurite archive could not be staged." >&2
    exit 1
fi

if [[ "${include_azurite}" == "true" ]]; then
    (
        cd -- "${azurite_staging}"
        borg create \
            --stats \
            --compression lz4 \
            "::sitewatch-azurite-${timestamp}" \
            azurite backups
    )
    echo "Created paired Azurite and SQL archive: sitewatch-azurite-${timestamp}"
fi

compact_repository=false
case "${BORG_RETENTION_ENABLED:-0}" in
    0)
        echo "Remote Borg retention is disabled; run --preview-retention before enabling it."
        ;;
    1)
        run_borg_retention database false
        compact_repository=true
        ;;
    *)
        echo "BORG_RETENTION_ENABLED must be set to 0 or 1." >&2
        exit 1
        ;;
esac

if [[ "${include_azurite}" == "true" ]]; then
    run_borg_retention azurite false
    compact_repository=true
fi

if [[ "${compact_repository}" == "true" ]]; then
    echo "Compacting the Borg repository."
    borg compact
fi
