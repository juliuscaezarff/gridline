// Exercise the exported handler with a file other than the process-wide store.
import { createServer } from 'node:http'
import { createAdmin } from '../../server/admin/index.js'
import { password } from './admin-leaderboard.mjs'

const admin = createAdmin({ password, file: process.argv[2] })
const server = createServer((req, res) => admin(req, res, new URL(req.url, 'http://localhost')))
server.listen(0, '127.0.0.1', () => console.log('listening on ' + server.address().port))
