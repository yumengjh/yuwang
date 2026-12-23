package cn.yumg.yuwanglu;

import androidx.appcompat.app.AppCompatDelegate;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Gives what the system draws around the page the app's theme, not the phone's. */
@CapacitorPlugin(name = "NightMode")
public class NightModePlugin extends Plugin {

    @PluginMethod
    public void set(PluginCall call) {
        String theme = call.getString("theme", "auto");
        int mode = switch (theme) {
            case "light" -> AppCompatDelegate.MODE_NIGHT_NO;
            case "dark" -> AppCompatDelegate.MODE_NIGHT_YES;
            default -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM;
        };
        getActivity().runOnUiThread(() -> {
            AppCompatDelegate.setDefaultNightMode(mode);
            call.resolve();
        });
    }
}
