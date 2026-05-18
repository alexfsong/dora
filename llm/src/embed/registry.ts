export type EmbedModelId = "jina-base-code" | "nomic-embed-text";

export interface EmbedModelSpec {
  readonly id: EmbedModelId;
  readonly dim: number;
  readonly approxBytes: number;
  readonly fileName: string;
  readonly url: string;
  readonly sha256?: string;
}

export const EMBED_MODELS: Record<EmbedModelId, EmbedModelSpec> = {
  "jina-base-code": {
    id: "jina-base-code",
    dim: 768,
    approxBytes: 322_000_000,
    fileName: "model.onnx",
    url: "https://huggingface.co/jinaai/jina-embeddings-v2-base-code/resolve/main/onnx/model.onnx",
  },
  "nomic-embed-text": {
    id: "nomic-embed-text",
    dim: 768,
    approxBytes: 274_000_000,
    fileName: "model.onnx",
    url: "https://huggingface.co/nomic-ai/nomic-embed-text-v1.5/resolve/main/onnx/model.onnx",
  },
};
