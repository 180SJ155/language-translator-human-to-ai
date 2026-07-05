import fs from "fs";
import path from "path";
import { config } from "../config.js";
import type {
  Ecosystem,
  VerificationHarness,
  VerificationStep,
  VerificationStepKind,
} from "../types.js";

/**
 * 自动探测目标项目的验证 Harness。
 *
 * 这是 Harness Engineering 的核心：无需任何人工配置，读取项目清单文件
 * （package.json / pom.xml / build.gradle / pyproject.toml）推断出可用的
 * build / typecheck / lint / test 命令，作为「代码是否正确」的客观信号源。
 */
export function detectHarness(targetDir: string): VerificationHarness {
  const has = (rel: string) => fs.existsSync(path.join(targetDir, rel));

  if (has("package.json")) {
    return detectNode(targetDir);
  }
  if (has("pom.xml")) {
    return detectMaven();
  }
  if (has("build.gradle") || has("build.gradle.kts")) {
    return detectGradle();
  }
  if (has("pyproject.toml") || has("setup.py") || has("pytest.ini") || has("requirements.txt")) {
    return detectPython(targetDir);
  }

  return {
    ecosystem: "unknown",
    steps: [],
    detected: false,
    notes: ["未识别到已知的项目类型（package.json / pom.xml / gradle / python）"],
  };
}

// ── Node ────────────────────────────────────────────────

function detectNode(targetDir: string): VerificationHarness {
  const notes: string[] = [];
  const pkg = readJson(path.join(targetDir, "package.json")) ?? {};
  const scripts = (pkg.scripts ?? {}) as Record<string, string>;
  const deps = {
    ...((pkg.dependencies as Record<string, string>) ?? {}),
    ...((pkg.devDependencies as Record<string, string>) ?? {}),
  } as Record<string, string>;

  const pm = detectPackageManager(targetDir);
  notes.push(`Node 项目，包管理器: ${pm}`);

  const { timeouts } = config.harness;
  const steps: VerificationStep[] = [];

  // typecheck: 优先 scripts.typecheck，其次在有 TS 依赖 + tsconfig 时用 tsc --noEmit
  if (config.harness.steps.typecheck) {
    if (scripts.typecheck && !isHangy(scripts.typecheck)) {
      steps.push(step("typecheck", `${pm} run typecheck`, timeouts.typecheckMs));
    } else if (deps.typescript && fs.existsSync(path.join(targetDir, "tsconfig.json"))) {
      steps.push(step("typecheck", `npx --no-install tsc --noEmit`, timeouts.typecheckMs));
      notes.push("typecheck 使用 tsc --noEmit（未找到 typecheck script）");
    }
  }

  // lint
  if (config.harness.steps.lint && scripts.lint && !isHangy(scripts.lint)) {
    steps.push(step("lint", `${pm} run lint`, timeouts.lintMs));
  }

  // build
  if (config.harness.steps.build && scripts.build && !isHangy(scripts.build)) {
    steps.push(step("build", `${pm} run build`, timeouts.buildMs));
  }

  // test — CI=1 环境变量会让多数 runner（vitest/CRA 等）自动退出 watch 模式
  if (config.harness.steps.test && scripts.test && !isHangy(scripts.test)) {
    steps.push(step("test", `${pm} run test`, timeouts.testMs));
  }

  const installCommand = installForPm(pm);

  return {
    ecosystem: "node",
    packageManager: pm,
    steps,
    installCommand,
    installTimeoutMs: timeouts.installMs,
    detected: steps.length > 0,
    notes,
  };
}

function detectPackageManager(targetDir: string): string {
  if (fs.existsSync(path.join(targetDir, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(targetDir, "yarn.lock"))) return "yarn";
  if (fs.existsSync(path.join(targetDir, "package-lock.json"))) return "npm";
  return "npm";
}

function installForPm(pm: string): string {
  if (pm === "pnpm") return "pnpm install";
  if (pm === "yarn") return "yarn install";
  return "npm install";
}

// ── Java (Maven) ────────────────────────────────────────

function detectMaven(): VerificationHarness {
  const { timeouts } = config.harness;
  const steps: VerificationStep[] = [];
  if (config.harness.steps.build) {
    steps.push(step("build", "mvn -q -B -DskipTests compile", timeouts.buildMs));
  }
  if (config.harness.steps.test) {
    steps.push(step("test", "mvn -q -B test", timeouts.testMs));
  }
  return {
    ecosystem: "java-maven",
    steps,
    installCommand: "mvn -q -B -DskipTests dependency:resolve",
    installTimeoutMs: timeouts.installMs,
    detected: steps.length > 0,
    notes: ["Maven 项目（pom.xml）"],
  };
}

// ── Java (Gradle) ───────────────────────────────────────

function detectGradle(): VerificationHarness {
  const { timeouts } = config.harness;
  const gradlew = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
  const steps: VerificationStep[] = [];
  if (config.harness.steps.build) {
    steps.push(step("build", `${gradlew} compileJava -q`, timeouts.buildMs));
  }
  if (config.harness.steps.test) {
    steps.push(step("test", `${gradlew} test -q`, timeouts.testMs));
  }
  return {
    ecosystem: "java-gradle",
    steps,
    detected: steps.length > 0,
    notes: ["Gradle 项目（build.gradle）"],
  };
}

// ── Python ──────────────────────────────────────────────

function detectPython(targetDir: string): VerificationHarness {
  const { timeouts } = config.harness;
  const steps: VerificationStep[] = [];
  const notes: string[] = ["Python 项目"];

  if (config.harness.steps.test) {
    steps.push(step("test", "pytest -q", timeouts.testMs));
  }

  const hasRequirements = fs.existsSync(path.join(targetDir, "requirements.txt"));
  const installCommand = hasRequirements
    ? "pip install -r requirements.txt"
    : undefined;

  return {
    ecosystem: "python",
    steps,
    installCommand,
    installTimeoutMs: timeouts.installMs,
    detected: steps.length > 0,
    notes,
  };
}

// ── helpers ─────────────────────────────────────────────

function step(
  kind: VerificationStepKind,
  command: string,
  timeoutMs: number,
): VerificationStep {
  return { kind, command, timeoutMs };
}

/** 命令是否包含挂起型关键字（dev server / watch 等），若是则跳过探测 */
function isHangy(command: string): boolean {
  const lower = command.toLowerCase();
  return config.harness.hangyPatterns.some((p) => lower.includes(p.toLowerCase()));
}

function readJson(filePath: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}
