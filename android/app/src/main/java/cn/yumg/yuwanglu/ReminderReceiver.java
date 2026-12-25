package cn.yumg.yuwanglu;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import org.json.JSONException;

/** An alarm went off, a button of a notification was pressed, or the phone restarted. */
public class ReminderReceiver extends BroadcastReceiver {

    static final String FIRE = "cn.yumg.yuwanglu.FIRE";
    static final String ANSWER = "cn.yumg.yuwanglu.ANSWER";

    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            String action = String.valueOf(intent.getAction());
            switch (action) {
                case FIRE -> Reminders.fire(context, intent.getData().getSchemeSpecificPart());
                case ANSWER -> {
                    String id = intent.getStringExtra(Reminders.ID);
                    // Only a tap on the notification itself takes it away.
                    Reminders.notifications(context).cancel(id, 0);
                    int minutes = intent.getIntExtra("again", 0);
                    if (minutes > 0) Reminders.again(context, id, minutes);
                    else Reminders.answer(context, id, intent.getStringExtra("action"));
                }
                default -> Reminders.restore(context);
            }
        } catch (JSONException e) {
            Log.e("Reminders", "Cannot read them", e);
        }
    }
}
