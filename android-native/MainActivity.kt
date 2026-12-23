package com.alphalink.a6700

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(AlphaLinkSonyBridgePlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
