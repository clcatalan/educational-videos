package ai.asleep.asleep_sdk_android_sampleapp.sleep

import ai.asleep.asleep_sdk_android_sampleapp.BuildConfig
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask

/** Persisted retries survive process death and reboot; credentials are never job extras. */
class JournalSyncJob : JobService() {
    private class JobRun {
        var stopped = false
        lateinit var task: FutureTask<Unit>
    }
    private val executor = Executors.newSingleThreadExecutor()
    private val runs = ConcurrentHashMap<Int, JobRun>()

    override fun onStartJob(params: JobParameters): Boolean {
        val run = JobRun()
        run.task = FutureTask {
            val ok = JournalSyncRunner(applicationContext).syncNow(BuildConfig.STUDY_API_BASE_URL.trimEnd('/') + "/api/research")
            synchronized(run) {
                if (!run.stopped) jobFinished(params, !ok && params.jobId == IMMEDIATE_JOB)
                runs.remove(params.jobId, run)
            }
            Unit
        }
        if (runs.putIfAbsent(params.jobId, run) != null) return false
        executor.execute(run.task)
        return true
    }
    override fun onStopJob(params: JobParameters): Boolean {
        runs.remove(params.jobId)?.let { run ->
            synchronized(run) { run.stopped = true; run.task.cancel(true) }
        }
        return true
    }
    override fun onDestroy() {
        runs.values.forEach { run -> synchronized(run) { run.stopped = true; run.task.cancel(true) } }
        runs.clear(); executor.shutdownNow(); super.onDestroy()
    }

    companion object {
        private const val PERIODIC_JOB = 927361
        private const val IMMEDIATE_JOB = 927362
        fun schedule(context: Context) {
            val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
            val component = ComponentName(context, JournalSyncJob::class.java)
            scheduler.schedule(JobInfo.Builder(PERIODIC_JOB, component).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true).setPeriodic(15 * 60 * 1000L).build())
            scheduler.schedule(JobInfo.Builder(IMMEDIATE_JOB, component).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true).setMinimumLatency(1000L).build())
        }
    }
}
