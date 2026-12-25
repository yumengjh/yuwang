package cn.yumg.yuwanglu;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.lang.ref.WeakReference;
import java.util.HashSet;
import org.json.JSONArray;
import org.json.JSONException;

/** What the page has to do with {@link Reminders}. */
@CapacitorPlugin(
    name = "Reminders",
    permissions = @Permission(alias = RemindersPlugin.NOTIFY, strings = { Manifest.permission.POST_NOTIFICATIONS })
)
public class RemindersPlugin extends Plugin {

    static final String NOTIFY = "notifications";
    private static WeakReference<RemindersPlugin> running = new WeakReference<>(null);

    /** Something was answered. */
    static void tell() {
        RemindersPlugin plugin = running.get();
        if (plugin != null) plugin.notifyListeners("answer", new JSObject());
    }

    @Override
    public void load() {
        running = new WeakReference<>(this);
        take(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        take(intent);
    }

    /** The app was opened by a notification. Once: from the list of recent apps it comes with the same intent. */
    private void take(Intent intent) {
        String id = intent == null ? null : intent.getStringExtra(Reminders.ID);
        if (id == null) return;
        intent.removeExtra(Reminders.ID);
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        try {
            Reminders.answer(getContext(), id, "open");
        } catch (JSONException e) {
            // An id is always a text.
            throw new IllegalStateException(e);
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        try {
            JSONArray known = call.getArray("known", new JSArray());
            HashSet<String> ids = new HashSet<>();
            for (int i = 0; i < known.length(); i++) ids.add(known.getString(i));
            Reminders.set(getContext(), call.getArray("items", new JSArray()), ids);
            call.resolve();
        } catch (JSONException e) {
            call.reject("Cannot read the reminders", e);
        }
    }

    private String state() {
        if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return "granted";
            NotificationChannel channel = Reminders.notifications(getContext()).getNotificationChannel(Reminders.CHANNEL);
            return channel.getImportance() == NotificationManager.IMPORTANCE_NONE ? "denied" : "granted";
        }
        boolean askable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState(NOTIFY) != PermissionState.DENIED;
        return askable && getPermissionState(NOTIFY) != PermissionState.GRANTED ? "ask" : "denied";
    }

    private void resolve(PluginCall call) {
        call.resolve(new JSObject().put("state", state()));
    }

    @PluginMethod
    public void permission(PluginCall call) {
        resolve(call);
    }

    @PluginMethod
    public void ask(PluginCall call) {
        if (state().equals("ask")) requestPermissionForAlias(NOTIFY, call, "asked");
        else resolve(call);
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        resolve(call);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        String app = getContext().getPackageName();
        Intent settings = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, app)
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", app, null));
        getActivity().startActivity(settings);
        call.resolve();
    }

    @PluginMethod
    public void answers(PluginCall call) {
        call.resolve(new JSObject().put("answers", Reminders.answers(getContext())));
    }

    @PluginMethod
    public void handled(PluginCall call) {
        Reminders.handled(getContext(), call.getInt("count", 0));
        call.resolve();
    }
}
