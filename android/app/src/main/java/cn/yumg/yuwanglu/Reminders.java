package cn.yumg.yuwanglu;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Notifications at a time. What they say and what they are about is the page's
 * business (src/app/notices.ts). Android forgets alarms when it restarts, and
 * has none that repeat on the minute: so they are kept here, and each sets the
 * next one.
 */
final class Reminders {

    static final String CHANNEL = "reminders";
    static final String ID = "reminder";
    private static final String AGAIN = "again ";

    private Reminders() {}

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences("reminders", Context.MODE_PRIVATE);
    }

    private static JSONArray read(Context context, String key) {
        try {
            return new JSONArray(store(context).getString(key, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** At once: the process may end right after. */
    private static void write(Context context, String key, JSONArray value) {
        store(context).edit().putString(key, value.toString()).commit();
    }

    /* ------------------------------ the list ------------------------------ */

    /**
     * These, in place of all there were. Those that come again in an hour stay
     * as long as they are among the `known`; so do the ones already shown.
     */
    static synchronized void set(Context context, JSONArray items, Set<String> known) throws JSONException {
        JSONArray old = read(context, "items");
        JSONArray next = new JSONArray();
        Set<String> there = new HashSet<>();
        for (int i = 0; i < items.length(); i++) {
            next.put(items.getJSONObject(i));
            there.add(items.getJSONObject(i).getString("id"));
        }
        long now = System.currentTimeMillis();
        for (int i = 0; i < old.length(); i++) {
            JSONObject item = old.getJSONObject(i);
            String id = item.getString("id");
            if (there.contains(id)) continue;
            // Its alarm is about to go off, or comes again.
            boolean stays = known.contains(about(id)) && (id.startsWith(AGAIN) || timeOf(item, now) <= now);
            if (stays) next.put(item);
            else alarms(context).cancel(alarm(context, id));
        }
        write(context, "items", next);
        for (int i = 0; i < next.length(); i++) schedule(context, next.getJSONObject(i), now);

        Set<String> shown = new HashSet<>(store(context).getStringSet("shown", new HashSet<>()));
        Set<String> left = new HashSet<>();
        for (String id : shown) {
            if (known.contains(id)) left.add(id);
            else notifications(context).cancel(id, 0);
        }
        store(context).edit().putStringSet("shown", left).commit();
    }

    /** After a restart, an update, or when the clock was changed. What was missed comes now. */
    static synchronized void restore(Context context) throws JSONException {
        JSONArray items = read(context, "items");
        long now = System.currentTimeMillis();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            if (timeOf(item, now) <= now) fire(context, item.getString("id"));
            else schedule(context, item, now);
        }
    }

    /** Show it, and see to the next time. */
    static synchronized void fire(Context context, String id) throws JSONException {
        JSONArray items = read(context, "items");
        JSONArray next = new JSONArray();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            if (!item.getString("id").equals(id)) {
                next.put(item);
                continue;
            }
            show(context, item);
            if (item.has("time")) {
                next.put(item);
                schedule(context, item, System.currentTimeMillis());
            }
        }
        write(context, "items", next);
    }

    /** The same once more, in so many minutes. */
    static synchronized void again(Context context, String id, int minutes) throws JSONException {
        JSONArray shown = read(context, "last");
        for (int i = 0; i < shown.length(); i++) {
            JSONObject item = shown.getJSONObject(i);
            if (!about(item.getString("id")).equals(id)) continue;
            JSONObject later = new JSONObject(item.toString());
            later.remove("at");
            later.remove("time");
            later.remove("weekday");
            later.put("id", AGAIN + id);
            later.put("on", System.currentTimeMillis() + minutes * 60_000L);
            write(context, "items", with(read(context, "items"), later));
            schedule(context, later, System.currentTimeMillis());
            return;
        }
    }

    /** In place of the one with its id. */
    private static JSONArray with(JSONArray items, JSONObject item) throws JSONException {
        JSONArray next = new JSONArray();
        for (int i = 0; i < items.length(); i++) {
            if (!items.getJSONObject(i).getString("id").equals(item.getString("id"))) next.put(items.getJSONObject(i));
        }
        return next.put(item);
    }

    /** The id the page knows it by. */
    private static String about(String id) {
        return id.startsWith(AGAIN) ? id.substring(AGAIN.length()) : id;
    }

    /* ------------------------------- the time ------------------------------ */

    /**
     * By the clock wherever the phone is: once at "2026-12-30T09:30", or the next
     * "09:30", of every day or of one day of the week (0 for Sunday).
     */
    private static long timeOf(JSONObject item, long now) throws JSONException {
        if (item.has("on")) return item.getLong("on");
        Calendar time = Calendar.getInstance();
        if (item.has("at")) {
            String[] part = item.getString("at").split("[-T:]");
            time.clear();
            time.set(number(part[0]), number(part[1]) - 1, number(part[2]), number(part[3]), number(part[4]));
            return time.getTimeInMillis();
        }
        String[] part = item.getString("time").split(":");
        time.setTimeInMillis(now);
        time.set(Calendar.HOUR_OF_DAY, number(part[0]));
        time.set(Calendar.MINUTE, number(part[1]));
        time.set(Calendar.SECOND, 0);
        time.set(Calendar.MILLISECOND, 0);
        int weekday = item.optInt("weekday", -1);
        while (time.getTimeInMillis() <= now || (weekday >= 0 && time.get(Calendar.DAY_OF_WEEK) != weekday + 1)) {
            time.add(Calendar.DATE, 1);
        }
        return time.getTimeInMillis();
    }

    private static int number(String text) {
        return Integer.parseInt(text);
    }

    private static void schedule(Context context, JSONObject item, long now) throws JSONException {
        long time = timeOf(item, now);
        PendingIntent alarm = alarm(context, item.getString("id"));
        AlarmManager alarms = alarms(context);
        // On the minute, also while the phone sleeps.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, alarm);
        } else {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, alarm);
        }
    }

    private static PendingIntent alarm(Context context, String id) {
        Intent intent = new Intent(context, ReminderReceiver.class).setAction(ReminderReceiver.FIRE).setData(link(id, "alarm"));
        return PendingIntent.getBroadcast(context, 0, intent, FLAGS);
    }

    /** Intents are told apart by this, and not by what else is in them. */
    private static Uri link(String id, String what) {
        return Uri.fromParts("reminder", id, what);
    }

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static AlarmManager alarms(Context context) {
        return (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    }

    /* --------------------------- the notification -------------------------- */

    static NotificationManager notifications(Context context) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "提醒", NotificationManager.IMPORTANCE_HIGH));
        }
        return manager;
    }

    private static void show(Context context, JSONObject item) throws JSONException {
        String id = about(item.getString("id"));
        Intent open = new Intent(context, MainActivity.class)
            .setAction("open")
            .setData(link(id, "open"))
            .putExtra(ID, id)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        String body = item.optString("body");
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF007AFF)
            .setContentTitle(item.optString("title"))
            .setContentText(body.isEmpty() ? null : body)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(Notification.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, FLAGS));
        JSONArray buttons = item.optJSONArray("buttons");
        for (int i = 0; buttons != null && i < buttons.length(); i++) {
            JSONObject button = buttons.getJSONObject(i);
            String action = button.getString("id");
            Intent answer = new Intent(context, ReminderReceiver.class)
                .setAction(ReminderReceiver.ANSWER)
                .setData(link(id, action))
                .putExtra(ID, id)
                .putExtra("action", action)
                .putExtra("again", button.optInt("again"));
            builder.addAction(
                new NotificationCompat.Action.Builder(0, button.getString("label"), PendingIntent.getBroadcast(context, 0, answer, FLAGS))
                    .setAuthenticationRequired(button.optBoolean("unlocked"))
                    .build()
            );
        }
        // What it said, should it come again.
        JSONArray last = with(read(context, "last"), item);
        while (last.length() > 50) last.remove(0);
        write(context, "last", last);
        Set<String> shown = new HashSet<>(store(context).getStringSet("shown", new HashSet<>()));
        shown.add(id);
        store(context).edit().putStringSet("shown", shown).commit();
        notifications(context).notify(id, 0, builder.build());
    }

    /* ----------------------------- the answers ---------------------------- */

    static JSONArray answers(Context context) {
        return read(context, "answers");
    }

    /** Kept until the page has seen to it: it may not be running. */
    static synchronized void answer(Context context, String id, String action) throws JSONException {
        write(context, "answers", answers(context).put(new JSONObject().put("id", id).put("action", action)));
        RemindersPlugin.tell();
    }

    static synchronized void handled(Context context, int count) {
        JSONArray left = answers(context);
        for (int i = 0; i < count && left.length() > 0; i++) left.remove(0);
        write(context, "answers", left);
    }
}
