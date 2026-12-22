export enum ErrorTypes {
  FILE_NOT_FOUND,
  INTERNAL_ERROR,
  FAILED_LOAD_RUNTIME,
  UNKNOWN_ERROR,
}

export interface LoadError {
  type: ErrorTypes;
  detail: string;
  stacktrace?: string;
}

export enum InitialLoadTypes {
  // Configs
  GLOBAL_CONFIG,
  EDITOR_STATE,
  // Project
  NEW_PROJECT,
  NEW_PROJECT_FALLBACK,
  PATH_PROJECT,
  PATH_IMAGE_PROJECT,
  PATH_PROJECT_LAST,
  PATH_IMAGE_PROJECT_LAST,
  IMAGE_CLIPBOARD,
  IMAGE_FILE,
  // Unknown
  UNKNOWN,
}
