#!/usr/bin/env bash
# =============================================================
# 新蓝恒成官网 · 发布冒烟脚本（P4-06）
#
# 用途：部署完成/回滚完成后，用一条命令确认「后端存活 + 核心读接口 + 关键页面」可用。
# 特点：只依赖 curl，不写业务数据（写入用例需显式开启）。
#
# 用法：
#   ./test/smoke.sh
#       默认：前端 http://127.0.0.1:3000，后端 http://127.0.0.1:3001
#
#   SITE_URL=https://www.example.com API_URL=https://www.example.com ./test/smoke.sh
#       生产（统一经 Nginx 同源）：API_URL 与 SITE_URL 相同，/health 由 Nginx 转发
#
#   SMOKE_WRITE=1 ./test/smoke.sh
#       追加「提交留言」写入用例；会写入一条 [SMOKE] 留言，需在后台手动删除
#
# 退出码：0 = 全部通过；1 = 存在失败项
# =============================================================
set -uo pipefail

SITE_URL="${SITE_URL:-http://127.0.0.1:3000}"
API_URL="${API_URL:-http://127.0.0.1:3001}"
SMOKE_WRITE="${SMOKE_WRITE:-0}"
TIMEOUT="${TIMEOUT:-10}"

SITE_URL="${SITE_URL%/}"
API_URL="${API_URL%/}"

PASS=0
FAIL=0
SKIP=0
CODE=""
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

pass() { PASS=$((PASS + 1)); printf '[PASS] %s\n' "$1"; }
fail() { FAIL=$((FAIL + 1)); printf '[FAIL] %s | %s\n' "$1" "${2:-}"; }
skip() { SKIP=$((SKIP + 1)); printf '[SKIP] %s | %s\n' "$1" "${2:-}"; }

# GET 请求：结果写入 $2，状态码写入全局 CODE（连接失败记为 000）
http_get() {
  local url="$1" out="$2"
  : > "$out"
  CODE="$(curl -sS -L --max-time "$TIMEOUT" -o "$out" -w '%{http_code}' "$url" 2>"$TMP_DIR/curl.err")" || CODE="000"
  [ -n "$CODE" ] || CODE="000"
}

# POST JSON：结果写入 $3，状态码写入全局 CODE
http_post_json() {
  local url="$1" data="$2" out="$3"
  : > "$out"
  CODE="$(curl -sS -L --max-time "$TIMEOUT" -X POST \
    -H 'Content-Type: application/json' --data "$data" \
    -o "$out" -w '%{http_code}' "$url" 2>>"$TMP_DIR/curl.err")" || CODE="000"
  [ -n "$CODE" ] || CODE="000"
}

snippet() { head -c 160 "$1" 2>/dev/null | tr '\n' ' '; }

# 断言：HTTP 200 且响应为 {code:"OK"} 信封
check_api_ok() {
  local name="$1" url="$2" body="$TMP_DIR/api.json"
  http_get "$url" "$body"
  if [ "$CODE" = "200" ] && grep -q '"code":"OK"' "$body"; then
    pass "$name"
  else
    fail "$name" "http=$CODE url=$url body=$(snippet "$body")"
  fi
}

# 断言：HTTP 200 且页面包含关键字
check_page() {
  local name="$1" url="$2" keyword="$3" body="$TMP_DIR/page.html"
  http_get "$url" "$body"
  if [ "$CODE" = "200" ] && grep -q "$keyword" "$body"; then
    pass "$name"
  else
    fail "$name" "http=$CODE url=$url 未匹配关键字「$keyword」"
  fi
}

# 从 JSON 中取第一个 slug 字段
first_slug() {
  sed -nE 's/.*"slug":"([^"]+)".*/\1/p' "$1" | head -1
}

echo "============================================="
echo "冒烟目标：SITE=$SITE_URL API=$API_URL 写入用例=$SMOKE_WRITE"
echo "============================================="

# ---------- 1. 后端存活 ----------
HEALTH_BODY="$TMP_DIR/health.json"
http_get "$API_URL/health" "$HEALTH_BODY"
if [ "$CODE" = "200" ] && grep -q '"status":"ok"' "$HEALTH_BODY"; then
  pass "后端健康检查 /health"
elif [ "$CODE" = "503" ]; then
  fail "后端健康检查 /health" "服务降级(503)：$(snippet "$HEALTH_BODY")"
else
  fail "后端健康检查 /health" "http=$CODE body=$(snippet "$HEALTH_BODY")"
fi

# ---------- 2. 核心公开读接口 ----------
check_api_ok "新闻列表 /api/news" "$API_URL/api/news?page=1&pageSize=1"
check_api_ok "产品列表 /api/products" "$API_URL/api/products"
check_api_ok "解决方案列表 /api/solutions" "$API_URL/api/solutions"
check_api_ok "招聘列表 /api/jobs" "$API_URL/api/jobs"
check_api_ok "首页 Banner /api/banners" "$API_URL/api/banners"

# 页面配置允许 404（前端有代码内兜底），只要求不是 5xx
CFG_BODY="$TMP_DIR/pagecfg.json"
http_get "$API_URL/api/page-configs/home/hero" "$CFG_BODY"
if [ "$CODE" = "200" ] || [ "$CODE" = "404" ]; then
  pass "页面配置 /api/page-configs/home/hero（200/404 均视为可用）"
else
  fail "页面配置 /api/page-configs/home/hero" "http=$CODE body=$(snippet "$CFG_BODY")"
fi

# ---------- 3. 关键页面 ----------
check_page "首页 /" "$SITE_URL/" "新蓝恒成"
check_page "新闻列表 /news" "$SITE_URL/news" "新闻"
check_page "产品列表 /products" "$SITE_URL/products" "产品"
check_page "后台登录页 /admin/login" "$SITE_URL/admin/login" "<html"

# ---------- 4. 详情页（用真实 slug 探测） ----------
NEWS_JSON="$TMP_DIR/news.json"
http_get "$API_URL/api/news?page=1&pageSize=1" "$NEWS_JSON"
NEWS_SLUG="$(first_slug "$NEWS_JSON")"
if [ -n "$NEWS_SLUG" ]; then
  check_page "新闻详情 /news/$NEWS_SLUG" "$SITE_URL/news/$NEWS_SLUG" "新蓝恒成"
else
  skip "新闻详情" "库中无已发布新闻，跳过"
fi

PRODUCT_JSON="$TMP_DIR/products.json"
http_get "$API_URL/api/products" "$PRODUCT_JSON"
PRODUCT_SLUG="$(first_slug "$PRODUCT_JSON")"
if [ -n "$PRODUCT_SLUG" ]; then
  check_page "产品详情 /products/$PRODUCT_SLUG" "$SITE_URL/products/$PRODUCT_SLUG" "新蓝恒成"
else
  skip "产品详情" "库中无已上架产品，跳过"
fi

# ---------- 5. 可选写入用例 ----------
if [ "$SMOKE_WRITE" = "1" ]; then
  WRITE_BODY="$TMP_DIR/write.json"
  PAYLOAD='{"name":"冒烟测试","phone":"00000000000","email":"","company":"smoke","content":"[SMOKE] 发布冒烟自动提交，请后台删除"}'
  http_post_json "$API_URL/api/messages" "$PAYLOAD" "$WRITE_BODY"
  if [ "$CODE" = "201" ] && grep -q '"code":"OK"' "$WRITE_BODY"; then
    MSG_ID="$(sed -nE 's/.*"id":([0-9]+).*/\1/p' "$WRITE_BODY" | head -1)"
    pass "提交留言 POST /api/messages（id=${MSG_ID:-?}，请后台删除）"
  else
    fail "提交留言 POST /api/messages" "http=$CODE body=$(snippet "$WRITE_BODY")"
  fi
else
  skip "提交留言（写入用例）" "设置 SMOKE_WRITE=1 启用"
fi

# ---------- 汇总 ----------
echo "---------------------------------------------"
printf '结果：PASS=%d FAIL=%d SKIP=%d\n' "$PASS" "$FAIL" "$SKIP"
if [ "$FAIL" -gt 0 ]; then
  echo "冒烟未通过，禁止继续放量；请查看上方 FAIL 行的 URL 与响应片段。"
  exit 1
fi
echo "冒烟通过。"
