const cron = require('node-cron');
const { markAbsences, closeStaleSessions } = require('../services/attendance.service');
const { appendFileSync } = require('fs');

function log(msg) {
  // eslint-disable-next-line no-console
  console.log(`[scheduler] ${new Date().toISOString()} ${msg}`);
}

/**
 * Every 10 minutes: auto-mark absences once the grace window has elapsed and close
 * forgotten punch-outs so the day can be evaluated (ADR-08, MR-11).
 */
function startScheduler() {
  cron.schedule('*/10 * * * *', async () => {
    try {
      const absences = await markAbsences();
      const stale = await closeStaleSessions();
      if (absences.updated || stale.closed) {
        log(`absences=${absences.updated} autoClosed=${stale.closed}`);
      }
    } catch (e) {
      log(`attendance sweep failed: ${e.message}`);
    }
  });

  // Nightly retention clean-up for the reminder queue (non destructive by default).
  cron.schedule('30 2 * * *', () => {
    log('nightly maintenance tick');
    try {
      appendFileSync('./storage/scheduler.log', `${new Date().toISOString()} nightly tick\n`);
    } catch {
      /* storage dir may not exist yet */
    }
  });

  log('started (every 10 minutes + nightly 02:30)');
}

module.exports = { startScheduler };
