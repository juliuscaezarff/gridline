import { defineConfig } from 'vite'
import { gameCard, inviteCard, isInvite } from './server/social.js'
import { logo, introduction } from './src/ui/welcome.js'

// Cache the WebGL renderer and the geometry library across game updates.
// Both stay behind the dynamic import until the player needs the 3D scene.
export default defineConfig({
  plugins: [
    {
      name: 'social-preview',
      transformIndexHtml(html, { originalUrl }) {
        const invite = originalUrl && isInvite(new URL(originalUrl, 'http://localhost'))
        return html
          .replace('<!-- Social preview -->', invite ? inviteCard : gameCard)
          .replace('<!-- Brand -->', logo)
          .replace('<!-- Game introduction -->', introduction)
      },
    },
  ],
  build: {
    rolldownOptions: {
      input: ['index.html', 'how-to-play.html', 'leaderboard.html', 'trackday.html'],
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'geometry', test: /three\/build\/three\.core\.js$/ },
            { name: 'webgl', test: /three\/build\/three\.module\.js$/ },
          ],
        },
      },
    },
  },
})
