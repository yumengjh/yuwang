package cn.yumg.yuwanglu;

import android.graphics.Color;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NightModePlugin.class);
        registerPlugin(ShareFilePlugin.class);
        registerPlugin(RemindersPlugin.class);
        super.onCreate(savedInstanceState);
        // Until the page is drawn, the window's own background shows.
        getBridge().getWebView().setBackgroundColor(Color.TRANSPARENT);
    }
}
