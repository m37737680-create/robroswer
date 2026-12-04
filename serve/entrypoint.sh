#!/usr/bin/env bash
set -euo pipefail

mode="${GAME_MODE:-renewal}"
packetver="${PACKETVER:-20211103}"
renewal="${RENEWAL:-true}"
db_host="${MYSQL_HOST:-db}"
db_name="${GAME_DB_NAME:-ragnarok}"
db_user="${MYSQL_USER:?MYSQL_USER is required}"
db_password="${MYSQL_PASSWORD:?MYSQL_PASSWORD is required}"
server_host="${GAME_HOST:-serve}"
bind_ip="${RATHENA_BIND_IP:-serve}"
use_md5_passwords="$(printf '%s' "${FLUX_USE_MD5_PASSWORDS:-no}" | tr '[:upper:]' '[:lower:]')"

case "$use_md5_passwords" in
	yes|no) ;;
	*)
		echo "Unsupported FLUX_USE_MD5_PASSWORDS: $use_md5_passwords (use yes or no)" >&2
		exit 1
		;;
esac

case "$mode" in
	renewal)
		packetver="${PACKETVER:-20211103}"
		renewal=true
		;;
	pre-renewal|prerenewal)
		mode=pre-renewal
		packetver="${PACKETVER:-20141022}"
		renewal=false
		;;
	*)
		echo "Unsupported GAME_MODE: $mode (use renewal or pre-renewal)" >&2
		exit 1
		;;
esac

case "$packetver" in
	20141022)
		mode=pre-renewal
		renewal=false
		;;
	20211103)
		mode=renewal
		renewal=true
		;;
	20250122)
		mode=renewal
		renewal=true
		;;
	*)
		echo "Unsupported PACKETVER: $packetver (supported: 20141022, 20211103, 20250122)" >&2
		exit 1
		;;
esac

replace_conf() {
	local file="$1"
	local key="$2"
	local value="$3"
	local escaped_value
	escaped_value="$(printf '%s' "$value" | sed 's/[\\&|]/\\&/g')"
	sed -i -E "s|^[[:space:]]*(//[[:space:]]*)?${key}:[[:space:]].*$|${key}: ${escaped_value}|" "$file"
}

rsync -a --delete --no-owner --no-group --chmod=u+rwX \
	--exclude='.git/' \
	--exclude='/conf??????/' \
	--exclude='/npc/' \
	--exclude='/db/' \
	--exclude='*.o' \
	--exclude='*.d' \
	--exclude='*.pid' \
	--exclude='char-server' \
	--exclude='login-server' \
	--exclude='map-server' \
	--exclude='web-server' \
	/source/rathena/ /rathena/

cd /rathena

pcre_compat_source=/usr/local/share/rathena-pcre2-compat
pcre_compat_dir=/tmp/rathena-pcre2-compat
mkdir -p "$pcre_compat_dir/include" "$pcre_compat_dir/lib" "$pcre_compat_dir/bin"
cp "$pcre_compat_source/pcre.h" "$pcre_compat_dir/include/pcre.h"
g++ -std=c++17 -fPIC -shared \
	-I"$pcre_compat_dir/include" \
	"$pcre_compat_source/pcre.cpp" \
	-lpcre2-8 \
	-Wl,-soname,libpcre.so \
	-o "$pcre_compat_dir/lib/libpcre.so"
cat > "$pcre_compat_dir/bin/pcre-config" <<EOF
#!/bin/sh
case "\${1:-}" in
	--version) echo "PCRE2 compatibility layer" ;;
	--cflags) echo "-I$pcre_compat_dir/include" ;;
	--libs) echo "-L$pcre_compat_dir/lib -lpcre" ;;
	*) exit 1 ;;
esac
EOF
chmod 0555 "$pcre_compat_dir/bin/pcre-config"
export PATH="$pcre_compat_dir/bin:$PATH"
export LD_LIBRARY_PATH="$pcre_compat_dir/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

# Allow claiming a roulette prize as soon as the server has selected it.
roulette_source=src/map/clif.cpp
if ! grep -q '^void clif_parse_roulette_item' "$roulette_source"; then
	echo "Could not find the roulette prize handler in $roulette_source" >&2
	exit 1
fi
sed -i '/^void clif_parse_roulette_item/,/^}/{
/sd->roulette.tick.*gettick()/,+2d
}' "$roulette_source"
if sed -n '/^void clif_parse_roulette_item/,/^}/p' "$roulette_source" | grep -q 'sd->roulette.tick'; then
	echo "Failed to remove the roulette prize cooldown in $roulette_source" >&2
	exit 1
fi

npc_selllist_source=src/map/npc.cpp
npc_selllist_buffers='char option_id[NAME_LENGTH + 8], option_val[NAME_LENGTH + 8], option_param[NAME_LENGTH + 8];'
if ! grep -Fq 'char option_id[NAME_LENGTH], option_val[NAME_LENGTH], option_param[NAME_LENGTH];' "$npc_selllist_source"; then
	if ! grep -Fq "$npc_selllist_buffers" "$npc_selllist_source"; then
		echo "Could not find the NPC sell-list buffers in $npc_selllist_source" >&2
		exit 1
	fi
else
	sed -i 's/char option_id\[NAME_LENGTH\], option_val\[NAME_LENGTH\], option_param\[NAME_LENGTH\];/char option_id[NAME_LENGTH + 8], option_val[NAME_LENGTH + 8], option_param[NAME_LENGTH + 8];/' "$npc_selllist_source"
fi

if ! grep -Fq "$npc_selllist_buffers" "$npc_selllist_source"; then
	echo "Failed to expand the NPC sell-list buffers in $npc_selllist_source" >&2
	exit 1
fi

replace_conf conf/inter_athena.conf login_server_ip "$db_host"
replace_conf conf/inter_athena.conf login_server_id "$db_user"
replace_conf conf/inter_athena.conf login_server_pw "$db_password"
replace_conf conf/inter_athena.conf login_server_db "$db_name"
replace_conf conf/inter_athena.conf ipban_db_ip "$db_host"
replace_conf conf/inter_athena.conf ipban_db_id "$db_user"
replace_conf conf/inter_athena.conf ipban_db_pw "$db_password"
replace_conf conf/inter_athena.conf ipban_db_db "$db_name"
replace_conf conf/inter_athena.conf char_server_ip "$db_host"
replace_conf conf/inter_athena.conf char_server_id "$db_user"
replace_conf conf/inter_athena.conf char_server_pw "$db_password"
replace_conf conf/inter_athena.conf char_server_db "$db_name"
replace_conf conf/inter_athena.conf map_server_ip "$db_host"
replace_conf conf/inter_athena.conf map_server_id "$db_user"
replace_conf conf/inter_athena.conf map_server_pw "$db_password"
replace_conf conf/inter_athena.conf map_server_db "$db_name"
replace_conf conf/inter_athena.conf web_server_ip "$db_host"
replace_conf conf/inter_athena.conf web_server_id "$db_user"
replace_conf conf/inter_athena.conf web_server_pw "$db_password"
replace_conf conf/inter_athena.conf web_server_db "$db_name"
replace_conf conf/inter_athena.conf log_db_ip "$db_host"
replace_conf conf/inter_athena.conf log_db_id "$db_user"
replace_conf conf/inter_athena.conf log_db_pw "$db_password"
replace_conf conf/inter_athena.conf log_db_db "$db_name"
replace_conf conf/char_athena.conf login_ip "$server_host"
replace_conf conf/char_athena.conf bind_ip "$bind_ip"
replace_conf conf/char_athena.conf char_ip "$server_host"
replace_conf conf/map_athena.conf char_ip "$server_host"
replace_conf conf/map_athena.conf bind_ip "$bind_ip"
replace_conf conf/map_athena.conf map_ip "$server_host"
replace_conf conf/login_athena.conf bind_ip "$bind_ip"
replace_conf conf/login_athena.conf use_MD5_passwords "$use_md5_passwords"

# ==========================================================
# NUOVA LOGICA: Creazione dinamica di defines_pre.hpp
# ==========================================================

if [ "$mode" = "renewal" ]; then
    echo "Generazione src/custom/defines_pre.hpp per server Renewal..."
    cat > src/custom/defines_pre.hpp <<EOF
// Generated by Docker Compose. Do not edit manually.
#ifndef CONFIG_CUSTOM_DEFINES_PRE_HPP
#define CONFIG_CUSTOM_DEFINES_PRE_HPP
#define ROBROWSER_PACKETVER ${packetver}
#define ROBROWSER_RENEWAL $([ "$renewal" = "true" ] && echo 1 || echo 0)
#endif
EOF
else # pre-renewal o prerenewal
    echo "Generazione src/custom/defines_pre.hpp per server Pre-Renewal..."
    cat > src/custom/defines_pre.hpp <<EOF
// Generated by Docker Compose. Do not edit manually.
#ifndef CONFIG_CUSTOM_DEFINES_PRE_HPP
#define CONFIG_CUSTOM_DEFINES_PRE_HPP
#define PACKET_OBFUSCATION_KEY1 0x290551EA
#define PACKET_OBFUSCATION_KEY2 0x2B952C75
#define PACKET_OBFUSCATION_KEY3 0x2D67669B
#endif
EOF
fi

# ==========================================================

PACKETVER="$packetver"
export RENEWAL="$renewal"
export PACKETVER
export MYSQL_HOST="$db_host"
export MYSQL_DATABASE="$db_name"
export MYSQL_USER="$db_user"
export MYSQL_PASSWORD="$db_password"

until MYSQL_PWD="$db_password" mysql -h"$db_host" -u"$db_user" -e "SELECT 1" > /dev/null 2>&1; do
	echo "Waiting for database to be ready..."
	sleep 2
done

if [ "$use_md5_passwords" = "yes" ]; then
	echo "Converting plaintext login passwords to MD5 where needed..."
	MYSQL_PWD="$db_password" mysql -h"$db_host" -u"$db_user" "$db_name" \
		-e "UPDATE login SET user_pass = MD5(user_pass) WHERE user_pass <> '' AND (CHAR_LENGTH(user_pass) <> 32 OR user_pass NOT REGEXP '^[A-Fa-f0-9]+$');"
fi


./configure --enable-packetver="$packetver" --with-pcre="$pcre_compat_dir"
if ! grep -Eq '^HAVE_PCRE[[:space:]]*=[[:space:]]*yes$' src/map/Makefile; then
	echo "The PCRE2 compatibility layer was not enabled in the rAthena build" >&2
	exit 1
fi
make clean
make server

/bin/bash /pre-import.sh
/bin/bash /20-fluxcp-schemas.sh
rm -f /rathena/.*.pid
./athena-start start
exec tail -f /dev/null
