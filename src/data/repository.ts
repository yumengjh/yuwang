import { indexedDBRepository } from "./indexeddb";
import type { Repository } from "./types";

/** The one place that decides where notes are kept. */
export const repository: Repository = indexedDBRepository;
