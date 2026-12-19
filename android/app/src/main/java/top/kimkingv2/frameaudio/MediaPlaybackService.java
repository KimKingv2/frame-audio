package top.kimkingv2.frameaudio;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;

import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import java.util.ArrayDeque;
import java.util.Deque;

public final class MediaPlaybackService extends Service {
    private static final String CHANNEL_ID = "frame_audio_playback";
    private static final int NOTIFICATION_ID = 7401;
    private static final String TAG = "FRAMEAudioMedia";
    private static final int MAX_PENDING_MEDIA_COMMANDS = 24;
    private static final int MAX_MEDIA_COMMAND_ATTEMPTS = 12;
    private static final long MEDIA_COMMAND_TTL_MS = 120_000L;
    private static final long MEDIA_COMMAND_ACK_TIMEOUT_MS = 2_500L;

    private static final String ACTION_METADATA = "top.kimkingv2.frameaudio.action.METADATA";
    private static final String ACTION_STATE = "top.kimkingv2.frameaudio.action.STATE";
    private static final String ACTION_PLAY = "top.kimkingv2.frameaudio.action.PLAY";
    private static final String ACTION_PAUSE = "top.kimkingv2.frameaudio.action.PAUSE";
    private static final String ACTION_TOGGLE = "top.kimkingv2.frameaudio.action.TOGGLE";
    private static final String ACTION_NEXT = "top.kimkingv2.frameaudio.action.NEXT";
    private static final String ACTION_PREVIOUS = "top.kimkingv2.frameaudio.action.PREVIOUS";
    private static final String ACTION_STOP = "top.kimkingv2.frameaudio.action.STOP";

    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_ARTIST = "artist";
    private static final String EXTRA_ALBUM = "album";
    private static final String EXTRA_ARTWORK = "artwork";
    private static final String EXTRA_STATE = "state";
    private static final String EXTRA_POSITION = "position";
    private static final String EXTRA_DURATION = "duration";
    private static final String EXTRA_RATE = "rate";

    private static volatile MediaPlaybackService instance;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private MediaSession mediaSession;
    private NotificationManager notificationManager;
    private final Deque<PendingMediaCommand> pendingMediaCommands = new ArrayDeque<>();
    private long nextMediaCommandId = 0L;
    private PendingMediaCommand inFlightMediaCommand;
    private Runnable mediaCommandAckTimeout;
    private Runnable mediaCommandRetry;

    private String title = "FRAME Audio";
    private String artist = "音訊播放器";
    private String album = "FRAME Audio";
    private Bitmap artwork;
    private boolean playing;
    private long positionMs;
    private long durationMs;
    private float playbackRate = 1.0f;

    public static void publishMetadata(
            Context context,
            String title,
            String artist,
            String album,
            String artworkDataUrl
    ) {
        MediaPlaybackService active = instance;
        if (active != null) {
            active.mainHandler.post(() -> {
                if (instance == active) {
                    active.applyMetadata(title, artist, album, artworkDataUrl);
                }
            });
            return;
        }

        Intent intent = new Intent(context, MediaPlaybackService.class)
                .setAction(ACTION_METADATA)
                .putExtra(EXTRA_TITLE, title)
                .putExtra(EXTRA_ARTIST, artist)
                .putExtra(EXTRA_ALBUM, album)
                .putExtra(EXTRA_ARTWORK, artworkDataUrl);
        startServiceCompat(context, intent);
    }

    public static void publishPlaybackState(
            Context context,
            String state,
            double positionSeconds,
            double durationSeconds,
            double rate
    ) {
        if ("none".equalsIgnoreCase(state)) {
            clear(context);
            return;
        }

        MediaPlaybackService active = instance;
        if (active != null) {
            active.mainHandler.post(() -> {
                if (instance == active) {
                    active.applyPlaybackState(state, positionSeconds, durationSeconds, rate);
                }
            });
            return;
        }

        Intent intent = new Intent(context, MediaPlaybackService.class)
                .setAction(ACTION_STATE)
                .putExtra(EXTRA_STATE, state)
                .putExtra(EXTRA_POSITION, positionSeconds)
                .putExtra(EXTRA_DURATION, durationSeconds)
                .putExtra(EXTRA_RATE, rate);
        startServiceCompat(context, intent);
    }

    public static void clear(Context context) {
        context.getApplicationContext().stopService(
                new Intent(context.getApplicationContext(), MediaPlaybackService.class)
        );
    }

    private static void startServiceCompat(Context context, Intent intent) {
        Context appContext = context.getApplicationContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            appContext.startForegroundService(intent);
        } else {
            appContext.startService(intent);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        notificationManager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        createNotificationChannel();

        mediaSession = new MediaSession(this, "FRAME Audio");
        mediaSession.setFlags(
                MediaSession.FLAG_HANDLES_MEDIA_BUTTONS
                        | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setSessionActivity(createContentIntent());
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                dispatchCommand("play", 0L);
            }

            @Override
            public void onPause() {
                dispatchCommand("pause", 0L);
            }

            @Override
            public void onSkipToNext() {
                dispatchCommand("next", 0L);
            }

            @Override
            public void onSkipToPrevious() {
                dispatchCommand("previous", 0L);
            }

            @Override
            public void onSeekTo(long position) {
                dispatchCommand("seek", position);
            }

            @Override
            public void onStop() {
                dispatchCommand("stop", 0L);
            }
        });
        mediaSession.setActive(true);
        updateSessionPlaybackState();

        startForegroundCompat(buildNotification());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_METADATA.equals(action)) {
            applyMetadata(
                    intent.getStringExtra(EXTRA_TITLE),
                    intent.getStringExtra(EXTRA_ARTIST),
                    intent.getStringExtra(EXTRA_ALBUM),
                    intent.getStringExtra(EXTRA_ARTWORK)
            );
        } else if (ACTION_STATE.equals(action)) {
            applyPlaybackState(
                    intent.getStringExtra(EXTRA_STATE),
                    intent.getDoubleExtra(EXTRA_POSITION, 0.0),
                    intent.getDoubleExtra(EXTRA_DURATION, 0.0),
                    intent.getDoubleExtra(EXTRA_RATE, 1.0)
            );
        } else if (ACTION_PLAY.equals(action)) {
            dispatchCommand("play", 0L);
        } else if (ACTION_PAUSE.equals(action)) {
            dispatchCommand("pause", 0L);
        } else if (ACTION_TOGGLE.equals(action)) {
            dispatchCommand(playing ? "pause" : "play", 0L);
        } else if (ACTION_NEXT.equals(action)) {
            dispatchCommand("next", 0L);
        } else if (ACTION_PREVIOUS.equals(action)) {
            dispatchCommand("previous", 0L);
        } else if (ACTION_STOP.equals(action)) {
            dispatchCommand("stop", 0L);
        }

        return START_NOT_STICKY;
    }

    private void applyMetadata(String nextTitle, String nextArtist, String nextAlbum, String artworkDataUrl) {
        String normalizedTitle = nonEmpty(nextTitle, "未命名音訊");
        String normalizedArtist = nonEmpty(nextArtist, "FRAME Audio");
        String normalizedAlbum = nonEmpty(nextAlbum, "FRAME Audio");
        boolean trackChanged = !title.equals(normalizedTitle)
                || !artist.equals(normalizedArtist)
                || !album.equals(normalizedAlbum);

        title = normalizedTitle;
        artist = normalizedArtist;
        album = normalizedAlbum;
        if (trackChanged) {
            positionMs = 0L;
            durationMs = 0L;
        }

        Bitmap nextArtwork = decodeArtwork(artworkDataUrl);
        if (nextArtwork != null) {
            // Let the old bitmap be reclaimed after MediaSession has received
            // the new metadata; do not recycle it while System UI may still
            // be parceling the previous metadata.
            artwork = nextArtwork;
        } else if (artworkDataUrl != null && artworkDataUrl.isEmpty()) {
            artwork = null;
        }

        publishSessionMetadata();
        updateSessionPlaybackState();
        refreshNotification();
    }

    private void publishSessionMetadata() {
        if (mediaSession == null) {
            return;
        }
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, album)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
        if (artwork != null && !artwork.isRecycled()) {
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ART, artwork);
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork);
        }
        mediaSession.setMetadata(metadata.build());
    }

    private void applyPlaybackState(String state, double positionSeconds, double durationSeconds, double rate) {
        boolean wasPlaying = playing;
        playing = "playing".equalsIgnoreCase(state) || "buffering".equalsIgnoreCase(state);
        positionMs = toMilliseconds(positionSeconds);
        long nextDurationMs = toMilliseconds(durationSeconds);
        if (nextDurationMs != durationMs) {
            durationMs = nextDurationMs;
            publishSessionMetadata();
        }
        playbackRate = rate > 0.0 && rate <= 4.0 ? (float) rate : 1.0f;

        if (wasPlaying != playing) {
            refreshNotification();
        }
        updateSessionPlaybackState();
    }

    private void updateSessionPlaybackState() {
        if (mediaSession == null) {
            return;
        }

        long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_SEEK_TO
                | PlaybackState.ACTION_STOP;

        int state = playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        float speed = playing ? playbackRate : 0.0f;
        PlaybackState playbackState = new PlaybackState.Builder()
                .setActions(actions)
                .setState(state, positionMs, speed, SystemClock.elapsedRealtime())
                .build();
        mediaSession.setPlaybackState(playbackState);
    }

    private void refreshNotification() {
        if (notificationManager != null && mediaSession != null) {
            notificationManager.notify(NOTIFICATION_ID, buildNotification());
        }
    }

    private Notification buildNotification() {
        PendingIntent contentIntent = createContentIntent();
        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_frame_audio)
                .setContentTitle(title)
                .setContentText(artist)
                .setSubText("FRAME Audio")
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setContentIntent(contentIntent)
                .setDeleteIntent(actionIntent(ACTION_STOP, 9006));

        builder.addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_previous, "上一首",
                actionIntent(ACTION_PREVIOUS, 9001)
        ).build());
        builder.addAction(new Notification.Action.Builder(
                playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "暫停" : "播放",
                actionIntent(ACTION_TOGGLE, 9002)
        ).build());
        builder.addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_next, "下一首",
                actionIntent(ACTION_NEXT, 9003)
        ).build());

        builder.setStyle(new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));

        return builder.build();
    }

    private PendingIntent createContentIntent() {
        Intent intent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
                this, 9000, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private PendingIntent actionIntent(String action, int requestCode) {
        Intent intent = new Intent(this, MediaPlaybackService.class).setAction(action);
        return PendingIntent.getService(
                this, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || notificationManager == null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "FRAME Audio 播放控制", NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("顯示目前播放內容與媒體控制");
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        notificationManager.createNotificationChannel(channel);
    }

    private void startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private Bitmap decodeArtwork(String dataUrl) {
        // The Web layer sends a thumbnail no larger than 512px. Bound the
        // encoded payload as a second line of defence against oversized input.
        if (dataUrl == null || dataUrl.isEmpty() || dataUrl.length() > 6_000_000) {
            return null;
        }
        int comma = dataUrl.indexOf(',');
        if (comma < 0 || comma >= dataUrl.length() - 1) {
            return null;
        }
        try {
            byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    public static void onActivityReady() {
        MediaPlaybackService active = instance;
        if (active != null) {
            active.mainHandler.post(active::retryPendingMediaCommandsNow);
        }
    }

    private void dispatchCommand(String action, long positionMs) {
        String normalizedAction = action;
        if ("toggle".equals(normalizedAction)) {
            normalizedAction = playing ? "pause" : "play";
        }
        if (!("play".equals(normalizedAction)
                || "pause".equals(normalizedAction)
                || "next".equals(normalizedAction)
                || "previous".equals(normalizedAction)
                || "seek".equals(normalizedAction)
                || "stop".equals(normalizedAction))) {
            return;
        }
        if (pendingMediaCommands.size() >= MAX_PENDING_MEDIA_COMMANDS) {
            Log.w(TAG, "Dropping media command because the pending queue is full: " + normalizedAction);
            return;
        }

        String commandId = "fa-" + SystemClock.elapsedRealtime() + "-" + (++nextMediaCommandId);
        pendingMediaCommands.addLast(new PendingMediaCommand(commandId, normalizedAction, positionMs));
        drainPendingMediaCommands();
    }

    private void drainPendingMediaCommands() {
        if (inFlightMediaCommand != null) return;
        removeExpiredMediaCommands();
        PendingMediaCommand command = pendingMediaCommands.peekFirst();
        if (command == null) return;
        if (command.attempts >= MAX_MEDIA_COMMAND_ATTEMPTS) {
            pendingMediaCommands.removeFirst();
            Log.w(TAG, "Media command expired after retries: " + command.action);
            drainPendingMediaCommands();
            return;
        }

        inFlightMediaCommand = command;
        command.attempts++;
        MainActivity.dispatchMediaCommandFromService(
                command.id,
                command.action,
                command.positionMs,
                handled -> mainHandler.post(() -> handleMediaCommandResult(command.id, handled))
        );

        mediaCommandAckTimeout = () -> handleMediaCommandResult(command.id, false);
        mainHandler.postDelayed(mediaCommandAckTimeout, MEDIA_COMMAND_ACK_TIMEOUT_MS);
    }

    private void handleMediaCommandResult(String commandId, boolean handled) {
        PendingMediaCommand command = inFlightMediaCommand;
        if (command == null || !command.id.equals(commandId)) return;
        if (mediaCommandAckTimeout != null) {
            mainHandler.removeCallbacks(mediaCommandAckTimeout);
            mediaCommandAckTimeout = null;
        }
        inFlightMediaCommand = null;

        if (handled) {
            PendingMediaCommand head = pendingMediaCommands.peekFirst();
            if (head != null && head.id.equals(command.id)) {
                pendingMediaCommands.removeFirst();
            }
            drainPendingMediaCommands();
            return;
        }
        scheduleMediaCommandRetry(command);
    }

    private void scheduleMediaCommandRetry(PendingMediaCommand command) {
        long age = SystemClock.elapsedRealtime() - command.createdAtMs;
        if (command.attempts >= MAX_MEDIA_COMMAND_ATTEMPTS || age >= MEDIA_COMMAND_TTL_MS) {
            PendingMediaCommand head = pendingMediaCommands.peekFirst();
            if (head != null && head.id.equals(command.id)) pendingMediaCommands.removeFirst();
            Log.w(TAG, "Media command was not acknowledged before expiry: " + command.action);
            drainPendingMediaCommands();
            return;
        }

        long exponent = Math.min(Math.max(0, command.attempts - 1), 4);
        long delayMs = Math.min(8_000L, 500L << exponent);
        if (mediaCommandRetry != null) mainHandler.removeCallbacks(mediaCommandRetry);
        mediaCommandRetry = () -> {
            mediaCommandRetry = null;
            drainPendingMediaCommands();
        };
        mainHandler.postDelayed(mediaCommandRetry, delayMs);
    }

    private void retryPendingMediaCommandsNow() {
        if (pendingMediaCommands.isEmpty()) return;
        if (mediaCommandRetry != null) {
            mainHandler.removeCallbacks(mediaCommandRetry);
            mediaCommandRetry = null;
        }
        // Re-send the same ID after Activity/WebView resume. JS de-duplicates
        // commands if the original evaluation completed but its callback stalled.
        if (inFlightMediaCommand != null) {
            if (mediaCommandAckTimeout != null) {
                mainHandler.removeCallbacks(mediaCommandAckTimeout);
                mediaCommandAckTimeout = null;
            }
            inFlightMediaCommand = null;
        }
        drainPendingMediaCommands();
    }

    private void removeExpiredMediaCommands() {
        long now = SystemClock.elapsedRealtime();
        while (!pendingMediaCommands.isEmpty()
                && now - pendingMediaCommands.peekFirst().createdAtMs >= MEDIA_COMMAND_TTL_MS) {
            PendingMediaCommand expired = pendingMediaCommands.removeFirst();
            Log.w(TAG, "Discarding expired media command: " + expired.action);
        }
    }

    private void clearPendingMediaCommands() {
        if (mediaCommandAckTimeout != null) mainHandler.removeCallbacks(mediaCommandAckTimeout);
        if (mediaCommandRetry != null) mainHandler.removeCallbacks(mediaCommandRetry);
        mediaCommandAckTimeout = null;
        mediaCommandRetry = null;
        inFlightMediaCommand = null;
        pendingMediaCommands.clear();
    }

    private static final class PendingMediaCommand {
        final String id;
        final String action;
        final long positionMs;
        final long createdAtMs = SystemClock.elapsedRealtime();
        int attempts;

        PendingMediaCommand(String id, String action, long positionMs) {
            this.id = id;
            this.action = action;
            this.positionMs = Math.max(0L, positionMs);
        }
    }

    private static String nonEmpty(String value, String fallback) {
        return value == null || value.trim().isEmpty() ? fallback : value.trim();
    }

    private static long toMilliseconds(double seconds) {
        if (Double.isNaN(seconds) || Double.isInfinite(seconds) || seconds <= 0.0) {
            return 0L;
        }
        return Math.min((long) (seconds * 1000.0), 7L * 24L * 60L * 60L * 1000L);
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Removing FRAME Audio from Android Recents is an explicit close.
        // Unlike moveTaskToBack(true), this must not leave an orphaned
        // foreground service or an inactive MediaSession notification.
        if (mediaSession != null) {
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                    .setState(PlaybackState.STATE_STOPPED, 0L, 0.0f)
                    .build());
            mediaSession.setMetadata(new MediaMetadata.Builder().build());
            mediaSession.setActive(false);
        }
        clearPendingMediaCommands();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        clearPendingMediaCommands();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        if (artwork != null && !artwork.isRecycled()) {
            artwork.recycle();
            artwork = null;
        }
        if (notificationManager != null) {
            notificationManager.cancel(NOTIFICATION_ID);
        }
        if (instance == this) {
            instance = null;
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
