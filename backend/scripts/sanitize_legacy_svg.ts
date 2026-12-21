/**
 * 存量 SVG 离线清洗脚本（默认只扫描，不写文件）
 *
 * 用法（在 backend/ 下执行）：
 *   npx tsx scripts/sanitize_legacy_svg.ts                 # 扫描 uploads/，输出待清洗清单
 *   npx tsx scripts/sanitize_legacy_svg.ts --write         # 实际覆盖清洗后的文件（先自行备份）
 *   npx tsx scripts/sanitize_legacy_svg.ts --dir=uploads/legacy --write
 *
 * 说明：
 *  - 不会自动执行，也不在应用启动/部署流程中调用
 *  - 仅处理 .svg；清洗规则与上传接口一致（去除脚本、foreignObject、事件属性、外链引用等）
 *  - 不会改动数据库；如文件大小变化，media.size 仍是上传时的旧值，需要时另行同步
 */

import fs from 'fs';
import path from 'path';
import { sanitizeSvg, SvgSanitizeError } from '../src/lib/svgSanitizer';

const args = process.argv.slice(2);
const write = args.includes('--write');
const dirArg = args.find((a) => a.startsWith('--dir='))?.split('=')[1] ?? 'uploads';
const root = path.resolve(process.cwd(), dirArg);

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.svg')) files.push(full);
  }
  return files;
}

function main() {
  if (!fs.existsSync(root)) {
    console.error(`目录不存在：${root}`);
    process.exit(1);
  }

  const files = walk(root);
  console.log(`扫描目录：${root}`);
  console.log(`SVG 文件：${files.length} 个${write ? '（--write 已开启，将覆盖原文件）' : '（只读模式，未修改任何文件）'}`);

  let changed = 0;
  let unchanged = 0;
  let failed = 0;
  let savedBytes = 0;

  for (const file of files) {
    const rel = path.relative(root, file);
    try {
      const original = fs.readFileSync(file);
      const clean = sanitizeSvg(original);
      if (clean === original.toString('utf8')) {
        unchanged += 1;
        continue;
      }
      changed += 1;
      savedBytes += original.length - Buffer.byteLength(clean);
      console.log(`[需清洗] ${rel}  ${original.length} -> ${Buffer.byteLength(clean)} bytes`);
      if (write) fs.writeFileSync(file, clean, 'utf8');
    } catch (err) {
      failed += 1;
      const reason = err instanceof SvgSanitizeError ? err.message : String(err);
      console.warn(`[跳过] ${rel}  ${reason}`);
    }
  }

  console.log(
    `完成：需清洗 ${changed}，已合规 ${unchanged}，无法解析 ${failed}` +
      (write ? `，已写回 ${changed} 个文件，减少 ${savedBytes} bytes` : ''),
  );
  if (!write && changed > 0) {
    console.log('确认无误后加 --write 执行覆盖（建议先备份 uploads/）');
  }
  if (failed > 0) process.exitCode = 1;
}

main();
