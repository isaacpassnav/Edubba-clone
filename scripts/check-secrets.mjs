import { execSync } from "node:child_process";

const SECRET_PATTERNS = [
  { name: "JWT token", pattern: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: "private key", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: "database URL with password", pattern: /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s:@/]+:[^\s@/]+@/ },
  { name: "AWS access key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "assigned secret", pattern: /\b(?:api[_-]?key|secret|token|password|passwd|pwd)\b\s*[:=]\s*["'][^"']{8,}["']/i },
  { name: "GitHub token", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
];

function stagedFiles() {
  const output = execSync("git diff --cached --name-only --diff-filter=ACM", {
    encoding: "utf8",
  });

  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function stagedContent(path) {
  try {
    return execSync(`git show :"${path}"`, {
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch {
    return "";
  }
}

function isForbiddenEnvFile(path) {
  const filename = path.split(/[\\/]/).pop() ?? "";
  return filename !== ".env.example" && /^\.env(?:\..+)?$/.test(filename);
}

const findings = [];

for (const file of stagedFiles()) {
  if (isForbiddenEnvFile(file)) {
    findings.push(`${file}: real .env files must not be committed`);
    continue;
  }

  if (file.endsWith("scripts/check-secrets.mjs")) {
    continue;
  }

  const content = stagedContent(file);
  for (const { name, pattern } of SECRET_PATTERNS) {
    if (pattern.test(content)) {
      findings.push(`${file}: possible ${name}`);
    }
  }
}

if (findings.length > 0) {
  console.error("Secret check failed:");
  console.error(findings.map((finding) => `- ${finding}`).join("\n"));
  process.exit(1);
}
