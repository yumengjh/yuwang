import { GUEST } from "./guest";
import { indexedDBRepository } from "./indexeddb";
import { createMemoryRepository } from "./memory";
import type { Repository } from "./types";

/** The one place that decides where notes are kept. */
export const repository: Repository = GUEST ? createMemoryRepository() : indexedDBRepository;
