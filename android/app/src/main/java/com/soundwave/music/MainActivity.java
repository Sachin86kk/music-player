package com.soundwave.music;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.*;
import android.widget.*;
import android.os.Build;

public class MainActivity extends Activity {
    private static final String HOME = "https://soundwave-production-ee9b7267.up.railway.app/";
    private static final String HOST = "soundwave-production-ee9b7267.up.railway.app";
    private WebView web;
    private FrameLayout root;
    private ProgressBar progress;
    private LinearLayout error;
    private View customView;
    private WebChromeClient.CustomViewCallback customCallback;
    private boolean failed;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(16,21,30));
        getWindow().setNavigationBarColor(Color.rgb(16,21,30));
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(16,21,30));
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(16,21,30));
        root.addView(web, new FrameLayout.LayoutParams(-1,-1));
        progress = new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-1,6);
        root.addView(progress,p);
        error = new LinearLayout(this);
        error.setOrientation(LinearLayout.VERTICAL);
        error.setGravity(android.view.Gravity.CENTER);
        error.setPadding(32,32,32,32);
        error.setBackgroundColor(Color.rgb(16,21,30));
        TextView message = new TextView(this);
        message.setText("SoundWave could not connect. Check your internet connection.");
        message.setTextColor(Color.WHITE);
        message.setGravity(android.view.Gravity.CENTER);
        error.addView(message);
        Button retry = new Button(this);
        retry.setText("Retry");
        retry.setOnClickListener(v -> { failed=false; error.setVisibility(View.GONE); web.loadUrl(HOME); });
        error.addView(retry);
        root.addView(error,new FrameLayout.LayoutParams(-1,-1));
        error.setVisibility(View.GONE);
        setContentView(root);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,true);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                Uri uri=request.getUrl();
                if(!request.isForMainFrame()) return false;
                if("https".equals(uri.getScheme()) && HOST.equals(uri.getHost())) return false;
                if("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW,uri)); } catch(Exception ignored){}
                }
                return true;
            }
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){
                failed=false; error.setVisibility(View.GONE); progress.setVisibility(View.VISIBLE);
            }
            @Override public void onPageFinished(WebView view,String url){
                progress.setVisibility(View.GONE);
                if(!failed) error.setVisibility(View.GONE);
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError problem){
                if(request.isForMainFrame()){ failed=true; error.setVisibility(View.VISIBLE); progress.setVisibility(View.GONE); }
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onProgressChanged(WebView v,int value){ progress.setProgress(value); progress.setVisibility(value==100?View.GONE:View.VISIBLE); }
            @Override public void onShowCustomView(View v,CustomViewCallback cb){
                if(customView!=null){cb.onCustomViewHidden();return;}
                customView=v;customCallback=cb;web.setVisibility(View.GONE);
                root.addView(v,new FrameLayout.LayoutParams(-1,-1)); fullscreen(true);
            }
            @Override public void onHideCustomView(){ exitVideo(); }
        });
        if(Build.VERSION.SDK_INT>=35)root.setOnApplyWindowInsetsListener((v,insets)->{
            android.graphics.Insets safe=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(safe.left,safe.top,safe.right,safe.bottom);return insets;
        });
        if(state==null)web.loadUrl(HOME);else if(web.restoreState(state)==null)web.loadUrl(HOME);
    }
    private void fullscreen(boolean enable){
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController c=getWindow().getInsetsController();
            if(c!=null){if(enable){c.hide(WindowInsets.Type.systemBars());c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);}else c.show(WindowInsets.Type.systemBars());}
        }else getWindow().getDecorView().setSystemUiVisibility(enable?5894:0);
    }
    private void exitVideo(){
        if(customView==null)return;
        root.removeView(customView);customView=null;web.setVisibility(View.VISIBLE);fullscreen(false);
        if(customCallback!=null)customCallback.onCustomViewHidden();customCallback=null;
    }
    @Override public void onBackPressed(){if(customView!=null){exitVideo();return;}if(web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override protected void onSaveInstanceState(Bundle state){web.saveState(state);super.onSaveInstanceState(state);}
    @Override protected void onDestroy(){exitVideo();web.destroy();super.onDestroy();}
}
