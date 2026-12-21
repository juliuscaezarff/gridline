export const defaultDifficulty = 'intermediate'
export const difficulties = {
  beginner: { name: 'Beginner', pace: 0.8, detail: 'AI brake early.' },
  intermediate: { name: 'Intermediate', pace: 0.91, detail: 'AI take corners faster.' },
  hard: { name: 'Hard', pace: 1, detail: 'AI race at full pace.' },
}

export const validDifficulty = (value, fallback = defaultDifficulty) =>
  typeof value === 'string' && Object.hasOwn(difficulties, value) ? value : fallback

// A substitute drives as a bot until the human reclaims the seat.
export const unassisted = (difficulty, car) => difficulty === 'hard' && !car.bot
