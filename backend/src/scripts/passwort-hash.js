// backend/src/scripts/passwort-hash.js
// Erzeugt einen bcrypt-Hash für ADMIN_PASSWORT_HASH in backend/.env.
// Aufruf: npm --workspace=backend run passwort-hash

import readline from 'node:readline';
import bcrypt from 'bcrypt';

const SALT_ROUNDS = 10;

// Liest eine Zeile vom Terminal ein, ohne die getippten Zeichen anzuzeigen.
function fragePasswort(prompt) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
            terminal: true,
        });

        const originalWrite = rl._writeToOutput.bind(rl);
        rl._writeToOutput = (text) => {
            if (rl.stdoutMuted) {
                if (text.includes('\n') || text.includes('\r')) {
                    originalWrite('\n');
                }
                return;
            }
            originalWrite(text);
        };

        rl.stdoutMuted = false;
        rl.question(prompt, (antwort) => {
            rl.close();
            resolve(antwort);
        });
        rl.stdoutMuted = true;
    });
}

const passwort = await fragePasswort('Passwort: ');
if (!passwort) {
    console.error('Kein Passwort eingegeben.');
    process.exit(1);
}

const bestaetigung = await fragePasswort('Passwort wiederholen: ');
if (passwort !== bestaetigung) {
    console.error('Die Passwörter stimmen nicht überein.');
    process.exit(1);
}

const hash = await bcrypt.hash(passwort, SALT_ROUNDS);
console.log('\nTrage diese Zeile in backend/.env ein:\n');
console.log(`ADMIN_PASSWORT_HASH='${hash}'`);
