"use client";

import { ChangeEvent, FormEvent, useMemo, useState } from "react";
import styles from "./page.module.css";
import {
  WorkflowAttachment,
  WorkflowNode,
  WorkflowSpecification,
  buildArtifacts,
} from "@/lib/workflow-generator";

type MessageRole = "assistant" | "user";

interface Message {
  id: string;
  role: MessageRole;
  text: string;
}

type InterviewStep =
  | "intro"
  | "goal"
  | "trigger"
  | "actions"
  | "success"
  | "test"
  | "instructions"
  | "wrap";

const DEFAULT_SPEC: WorkflowSpecification = {
  title: "Workflow Baru",
  summary: "",
  trigger: null,
  actions: [],
  successCriteria: [],
  testPlan: [],
  instructions: [],
  datasets: [],
  externalSystems: [],
  tags: ["ai-generated", "draft"],
};

const QUESTIONS: Record<InterviewStep, string> = {
  intro:
    "Halo! Saya Architect AI untuk workflow n8n kamu. Kita akan membangun workflow berdasarkan kebutuhanmu secara bertahap.",
  goal:
    "Mulai dari sini, beri tahu saya nama workflow dan tujuan utamanya. Contoh: \"Lead Qualification Bot - menyaring prospek masuk berdasarkan skor MQL\"",
  trigger:
    "Apa trigger utama workflow? Jelaskan aplikasi, event, metode, dan endpoint kalau ada. Contoh: App: Telegram, Event: Pesan baru, Method: POST, Endpoint: /webhook/telegram.",
  actions:
    "Sebutkan aksi-aksi yang perlu dijalankan secara berurutan. Gunakan format: Nama aksi - Aplikasi - Deskripsi singkat - Input kunci - Output penting.",
  success:
    "Apa kriteria keberhasilan workflow ini? Contoh: Semua prospek bernilai >70 diberi tag 'Qualified'.",
  test:
    "Bagaimana rencana pengujian atau validasi sebelum go live? Contoh: Uji dengan 5 data dummy dan verifikasi log.",
  instructions:
    "Ada instruksi operasional tambahan, SOP, atau catatan keamanan yang harus diketahui tim?",
  wrap:
    "Hebat! Artefak otomatis sudah tersedia di panel kanan. Periksa kembali dan lakukan penyesuaian jika diperlukan.",
};

const STEP_SEQUENCE: InterviewStep[] = [
  "goal",
  "trigger",
  "actions",
  "success",
  "test",
  "instructions",
  "wrap",
];

const generateId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const emptyNode = (type: WorkflowNode["type"]): WorkflowNode => ({
  id: `${type}-${generateId()}`,
  type,
  app: "",
  name: type === "trigger" ? "Trigger Utama" : "Aksi Baru",
  description: "",
  inputs: {},
  outputs: {},
});

const clone = <T,>(value: T): T =>
  typeof structuredClone === "function"
    ? structuredClone(value)
    : (JSON.parse(JSON.stringify(value)) as T);

function parseList(value: string) {
  return value
    .split(/\n|;/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function parseTrigger(input: string, previous: WorkflowNode | null) {
  const base = previous ?? emptyNode("trigger");
  const appMatch = input.match(/app(?:likasi)?\s*[:=-]\s*([^\n;,]+)/i);
  const eventMatch = input.match(/event\s*[:=-]\s*([^\n;,]+)/i);
  const methodMatch = input.match(/method\s*[:=-]\s*([a-z]+)/i);
  const pathMatch = input.match(/(?:path|endpoint)\s*[:=-]\s*([^\n;,]+)/i);
  const description =
    input.match(/deskripsi\s*[:=-]\s*([^\n]+)/i)?.[1]?.trim() ?? input.trim();

  return {
    ...base,
    id: base.id || `trigger-${generateId()}`,
    app: appMatch ? normalizeText(appMatch[1]) : base.app,
    name: eventMatch
      ? `Trigger: ${normalizeText(eventMatch[1])}`
      : base.name || "Trigger Utama",
    description,
    inputs: {
      ...base.inputs,
      ...(methodMatch && { method: methodMatch[1].toUpperCase() }),
      ...(pathMatch && { path: pathMatch[1].trim() }),
    },
    outputs: base.outputs,
  } satisfies WorkflowNode;
}

function parseActions(input: string) {
  const lines = parseList(input);

  return lines.map((line, index) => {
    const [name, app, description, inputs] = line
      .split(/\s*-\s*/)
      .map((segment) => segment.trim());

    const inputPairs: Record<string, string> = {};
    const outputPairs: Record<string, string> = {};

    if (inputs) {
      inputs.split(",").forEach((pair) => {
        const [key, value] = pair.split(":").map((item) => item.trim());
        if (key && value) {
          if (key.toLowerCase().startsWith("output")) {
            outputPairs[key] = value;
          } else {
            inputPairs[key] = value;
          }
        }
      });
    }

    return {
      id: `action-${index}-${generateId()}`,
      type: "action",
      name: name || `Aksi ${index + 1}`,
      app: app || "n8n Custom",
      description: description || "",
      inputs: Object.keys(inputPairs).length ? inputPairs : { source: "Previous step" },
      outputs: Object.keys(outputPairs).length
        ? outputPairs
        : { result: "Response body" },
    } satisfies WorkflowNode;
  });
}

function updateSpecFromAnswer(
  step: InterviewStep,
  rawInput: string,
  draft: WorkflowSpecification,
) {
  const input = rawInput.trim();
  const next = clone(draft);

  switch (step) {
    case "goal": {
      const sentences = input.split(/[\n.]/).filter(Boolean);
      if (sentences.length > 0) {
        next.title = sentences[0].replace(/[:-].*/, "").trim();
      }
      next.summary = input;
      if (!next.tags.includes("workflow-ai")) {
        next.tags.push("workflow-ai");
      }
      break;
    }
    case "trigger": {
      next.trigger = parseTrigger(input, next.trigger);
      break;
    }
    case "actions": {
      const parsedActions = parseActions(input);
      next.actions = parsedActions.length ? parsedActions : next.actions;
      break;
    }
    case "success": {
      const criteria = parseList(input);
      next.successCriteria = criteria.length ? criteria : next.successCriteria;
      break;
    }
    case "test": {
      const tests = parseList(input);
      next.testPlan = tests.length ? tests : next.testPlan;
      break;
    }
    case "instructions": {
      const notes = parseList(input);
      next.instructions = notes.length ? notes : next.instructions;
      break;
    }
    default:
      break;
  }

  return next;
}

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function Home() {
  const [step, setStep] = useState<InterviewStep>("goal");
  const [messages, setMessages] = useState<Message[]>(() => [
    { id: generateId(), role: "assistant", text: QUESTIONS.intro },
    { id: generateId(), role: "assistant", text: QUESTIONS.goal },
  ]);
  const [currentInput, setCurrentInput] = useState("");
  const [spec, setSpec] = useState<WorkflowSpecification>(DEFAULT_SPEC);

  const artifacts = useMemo(() => buildArtifacts(spec), [spec]);

  const handleSend = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!currentInput.trim()) {
      return;
    }

    const answer = currentInput.trim();
    setMessages((prev) => [
      ...prev,
      { id: generateId(), role: "user", text: answer },
    ]);

    setSpec((prevSpec) => updateSpecFromAnswer(step, answer, prevSpec));
    setCurrentInput("");

    const currentIndex = STEP_SEQUENCE.indexOf(step);
    const nextStep =
      currentIndex >= 0 && currentIndex < STEP_SEQUENCE.length - 1
        ? STEP_SEQUENCE[currentIndex + 1]
        : "wrap";

    if (nextStep !== step) {
      setStep(nextStep);
      setMessages((prev) => [
        ...prev,
        { id: generateId(), role: "assistant", text: QUESTIONS[nextStep] },
      ]);
    }
  };

  const handleAttachment = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files) return;

    const attachments: WorkflowAttachment[] = [];
    for (const file of files) {
      attachments.push({
        id: generateId(),
        name: file.name,
        type: file.type || "application/octet-stream",
        note: `${file.size} bytes`,
      });
    }
    setSpec((prev) => ({
      ...prev,
      datasets: [...prev.datasets, ...attachments],
    }));
    event.target.value = "";
  };

  const handleManualNodeUpdate = (
    nodeIndex: number,
    field: keyof WorkflowNode,
    value: string,
  ) => {
    setSpec((prev) => {
      const next = clone(prev);
      let parsed: unknown = value;
      if (field === "inputs" || field === "outputs") {
        try {
          parsed = value ? JSON.parse(value) : {};
        } catch {
          parsed = next.actions[nodeIndex][field];
        }
      }
      next.actions[nodeIndex] = {
        ...next.actions[nodeIndex],
        [field]: parsed,
      } as WorkflowNode;
      return next;
    });
  };

  const handleTriggerUpdate = (field: keyof WorkflowNode, value: string) => {
    setSpec((prev) => {
      const trigger = prev.trigger ?? emptyNode("trigger");
      const nextTrigger =
        field === "inputs" || field === "outputs"
          ? (() => {
              try {
                return { ...trigger, [field]: value ? JSON.parse(value) : {} };
              } catch {
                return trigger;
              }
            })()
          : { ...trigger, [field]: value };
      return {
        ...prev,
        trigger: nextTrigger,
      };
    });
  };

  const handleAddAction = () => {
    setSpec((prev) => ({
      ...prev,
      actions: [...prev.actions, emptyNode("action")],
    }));
  };

  const handleRemoveAction = (index: number) => {
    setSpec((prev) => ({
      ...prev,
      actions: prev.actions.filter((_, idx) => idx !== index),
    }));
  };

  const handleDownloadJson = () => {
    downloadFile(
      `${spec.title.replace(/\s+/g, "-").toLowerCase()}-workflow.json`,
      JSON.stringify(artifacts.workflowJson, null, 2),
      "application/json",
    );
  };

  const handleDownloadDoc = () => {
    downloadFile(
      `${spec.title.replace(/\s+/g, "-").toLowerCase()}-technical-doc.md`,
      artifacts.technicalDoc,
      "text/markdown",
    );
  };

  const handleDownloadGuide = () => {
    downloadFile(
      `${spec.title.replace(/\s+/g, "-").toLowerCase()}-usage-guide.md`,
      artifacts.usageGuide,
      "text/markdown",
    );
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>n8n AI Workflow Architect</h1>
          <p>
            Agen AI untuk mendesain, mendokumentasikan, dan menyiapkan workflow n8n
            langsung dari obrolan terstruktur.
          </p>
        </div>
        <div className={styles.badges}>
          <span className={styles.badge}>Telegram-first</span>
          <span className={styles.badge}>AI Memory</span>
          <span className={styles.badge}>n8n native</span>
        </div>
      </header>

      <main className={styles.main}>
        <section className={styles.chatPanel}>
          <div className={styles.chatHeader}>
            <h2>Asisten Telegram</h2>
            <p>
              Jawab pertanyaan agent. Semua detail disinkronkan ke canvas workflow,
              dokumentasi, dan instruksi otomatis.
            </p>
          </div>
          <div className={styles.messages}>
            {messages.map((message) => (
              <div
                key={message.id}
                className={
                  message.role === "assistant" ? styles.messageBot : styles.messageUser
                }
              >
                <span>{message.text}</span>
              </div>
            ))}
          </div>
          <form className={styles.composer} onSubmit={handleSend}>
            <textarea
              placeholder="Ketik jawabanmu di sini..."
              value={currentInput}
              onChange={(event) => setCurrentInput(event.target.value)}
            />
            <div className={styles.composerActions}>
              <label className={styles.uploadButton}>
                <input
                  type="file"
                  multiple
                  onChange={handleAttachment}
                  className={styles.hiddenInput}
                />
                Unggah Lampiran
              </label>
              <button type="submit">Kirim</button>
            </div>
          </form>
        </section>

        <section className={styles.canvasPanel}>
          <div className={styles.flex}>
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3>Canvas Workflow</h3>
                <span>Sinkron otomatis dengan percakapan</span>
              </div>

              <div className={styles.fieldGroup}>
                <label>Nama Workflow</label>
                <input
                  value={spec.title}
                  onChange={(event) =>
                    setSpec((prev) => ({ ...prev, title: event.target.value }))
                  }
                  placeholder="Contoh: Lead Qualification Bot"
                />
              </div>
              <div className={styles.fieldGroup}>
                <label>Ringkasan Tujuan</label>
                <textarea
                  value={spec.summary}
                  onChange={(event) =>
                    setSpec((prev) => ({ ...prev, summary: event.target.value }))
                  }
                  placeholder="Deskripsikan nilai bisnis workflow"
                  rows={3}
                />
              </div>

              <div className={styles.subsection}>
                <h4>Trigger</h4>
                <div className={styles.fieldGrid}>
                  <label>Aplikasi</label>
                  <input
                    value={spec.trigger?.app ?? ""}
                    onChange={(event) => handleTriggerUpdate("app", event.target.value)}
                  />
                  <label>Nama</label>
                  <input
                    value={spec.trigger?.name ?? ""}
                    onChange={(event) => handleTriggerUpdate("name", event.target.value)}
                  />
                  <label>Deskripsi</label>
                  <textarea
                    value={spec.trigger?.description ?? ""}
                    rows={2}
                    onChange={(event) =>
                      handleTriggerUpdate("description", event.target.value)
                    }
                  />
                  <label>Konfigurasi (JSON)</label>
                  <textarea
                    value={JSON.stringify(spec.trigger?.inputs ?? {}, null, 2)}
                    rows={4}
                    onChange={(event) => handleTriggerUpdate("inputs", event.target.value)}
                  />
                </div>
              </div>

              <div className={styles.subsection}>
                <div className={styles.subheader}>
                  <h4>Aksi</h4>
                  <button type="button" onClick={handleAddAction}>
                    Tambah Aksi
                  </button>
                </div>
                {spec.actions.length === 0 && (
                  <p className={styles.emptyState}>
                    Belum ada aksi. Jawab pertanyaan asisten atau tambahkan manual.
                  </p>
                )}
                {spec.actions.map((action, index) => (
                  <div key={action.id} className={styles.actionCard}>
                    <div className={styles.actionHeader}>
                      <h5>
                        {index + 1}. {action.name}
                      </h5>
                      <button type="button" onClick={() => handleRemoveAction(index)}>
                        Hapus
                      </button>
                    </div>
                    <div className={styles.fieldGrid}>
                      <label>Aplikasi</label>
                      <input
                        value={action.app}
                        onChange={(event) =>
                          handleManualNodeUpdate(index, "app", event.target.value)
                        }
                      />
                      <label>Nama</label>
                      <input
                        value={action.name}
                        onChange={(event) =>
                          handleManualNodeUpdate(index, "name", event.target.value)
                        }
                      />
                      <label>Deskripsi</label>
                      <textarea
                        rows={2}
                        value={action.description}
                        onChange={(event) =>
                          handleManualNodeUpdate(index, "description", event.target.value)
                        }
                      />
                      <label>Input (JSON)</label>
                      <textarea
                        rows={3}
                        value={JSON.stringify(action.inputs, null, 2)}
                        onChange={(event) =>
                          handleManualNodeUpdate(index, "inputs", event.target.value)
                        }
                      />
                      <label>Output (JSON)</label>
                      <textarea
                        rows={3}
                        value={JSON.stringify(action.outputs, null, 2)}
                        onChange={(event) =>
                          handleManualNodeUpdate(index, "outputs", event.target.value)
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className={styles.gridTwo}>
                <div className={styles.fieldGroup}>
                  <label>Kriteria Keberhasilan</label>
                  <textarea
                    rows={3}
                    value={spec.successCriteria.join("\n")}
                    onChange={(event) =>
                      setSpec((prev) => ({
                        ...prev,
                        successCriteria: parseList(event.target.value),
                      }))
                    }
                  />
                </div>
                <div className={styles.fieldGroup}>
                  <label>Rencana Pengujian</label>
                  <textarea
                    rows={3}
                    value={spec.testPlan.join("\n")}
                    onChange={(event) =>
                      setSpec((prev) => ({
                        ...prev,
                        testPlan: parseList(event.target.value),
                      }))
                    }
                  />
                </div>
              </div>

              <div className={styles.gridTwo}>
                <div className={styles.fieldGroup}>
                  <label>Sistem Eksternal</label>
                  <textarea
                    rows={3}
                    value={spec.externalSystems.join("\n")}
                    onChange={(event) =>
                      setSpec((prev) => ({
                        ...prev,
                        externalSystems: parseList(event.target.value),
                      }))
                    }
                  />
                </div>
                <div className={styles.fieldGroup}>
                  <label>Instruksi Tambahan</label>
                  <textarea
                    rows={3}
                    value={spec.instructions.join("\n")}
                    onChange={(event) =>
                      setSpec((prev) => ({
                        ...prev,
                        instructions: parseList(event.target.value),
                      }))
                    }
                  />
                </div>
              </div>
            </div>

            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3>Artefak Otomatis</h3>
                <span>Download hasil siap pakai</span>
              </div>

              <div className={styles.downloadGrid}>
                <button type="button" onClick={handleDownloadJson}>
                  Unduh Workflow JSON
                </button>
                <button type="button" onClick={handleDownloadDoc}>
                  Unduh Dokumentasi
                </button>
                <button type="button" onClick={handleDownloadGuide}>
                  Unduh Instruksi
                </button>
              </div>

              <div className={styles.preview}>
                <h4>Preview Workflow JSON</h4>
                <pre>{JSON.stringify(artifacts.workflowJson, null, 2)}</pre>
              </div>
              <div className={styles.preview}>
                <h4>Dokumentasi Teknis</h4>
                <pre>{artifacts.technicalDoc}</pre>
              </div>
              <div className={styles.preview}>
                <h4>Instruksi Penggunaan</h4>
                <pre>{artifacts.usageGuide}</pre>
              </div>

              <div className={styles.datasets}>
                <h4>Lampiran</h4>
                {spec.datasets.length === 0 ? (
                  <p>Tidak ada lampiran. Upload contoh data di panel chat.</p>
                ) : (
                  <ul>
                    {spec.datasets.map((file) => (
                      <li key={file.id}>
                        {file.name} · {file.note}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
