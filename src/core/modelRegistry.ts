import { config } from "../config.js";

export type ResolvedModel = {
  publicModel: string;
  backendModel: string;
  supportsStreaming: boolean;
};

export function resolveModel(model: string): ResolvedModel {
  return {
    publicModel: model,
    backendModel: config.defaultBackendModel,
    supportsStreaming: true
  };
}
