import type { Node } from "web-tree-sitter";
import type { Span } from "./types.js";

export function spanFromNode(node: Node): Span {
  return {
    startLine: node.startPosition.row + 1,
    startCol: node.startPosition.column + 1,
    endLine: node.endPosition.row + 1,
    endCol: node.endPosition.column + 1,
    byteStart: node.startIndex,
    byteEnd: node.endIndex,
  };
}
