import { rosterCommands } from '../domain/roster';
import type { CommandRegistry } from './engine';

export const registry: CommandRegistry = {
  ...rosterCommands,
};
