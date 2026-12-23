package com.alphalink.a6700

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.usb.UsbManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import androidx.documentfile.provider.DocumentFile
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Calendar
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/**
 * All-in-one Native Android Bridge for AlphaLink 6700 (Sony ILCE-6700).
 *
 * Implements:
 * 1) Real Sony BLE Remote Control (Service 8000FF00 / Characteristic FF01)
 * 2) Real Sony BLE Location Info Link helper (Service 8000DD00 / Characteristic DD11)
 * 3) Real USB Host detection & permission request (Sony Vendor ID 0x054C)
 * 4) Real MediaStore album export (Pictures/AlphaLink6700/)
 * 5) Real Android SAF removable SD card LUT directory writer (/PRIVATE/SONY/PRO/LUT/)
 *
 * Note: For full wired RAW transfer & live-view PTP control, link libgphoto2 (>= 2.5.32)
 * via Android NDK and pass UsbDeviceConnection.fileDescriptor to libgphoto2.
 */
@CapacitorPlugin(
    name = "AlphaLinkSonyBridge",
    permissions = [
        Permission(
            alias = "bluetooth",
            strings = [
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT
            ]
        ),
        Permission(
            alias = "location",
            strings = [
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ]
        )
    ]
)
class AlphaLinkSonyBridgePlugin : Plugin() {

    companion object {
        private const val SONY_VENDOR_ID = 0x054C
        private const val SONY_COMPANY_ID = 0x012D
        private const val SONY_CAMERA_AD_TYPE = 0x03
        private const val ACTION_USB_PERMISSION = "com.alphalink.a6700.USB_PERMISSION"
        private const val PREFS_NAME = "alphalink_prefs"
        private const val KEY_SD_TREE_URI = "sd_lut_tree_uri"

        // Verified Sony BLE Remote Control UUIDs (RMT-P1BT / ILCE-6700 compatible)
        private val UUID_REMOTE_SERVICE = UUID.fromString("8000ff00-ff00-ffff-ffff-ffffffffffff")
        private val UUID_REMOTE_CMD = UUID.fromString("8000ff01-ff00-ffff-ffff-ffffffffffff")

        // Verified Sony BLE Location Info Link UUIDs (Alpha GPS / Creators' App compatible)
        private val UUID_LOCATION_SERVICE = UUID.fromString("8000dd00-dd00-ffff-ffff-ffffffffffff")
        private val UUID_LOCATION_INFO = UUID.fromString("8000dd11-dd00-ffff-ffff-ffffffffffff")

        // Sony RemoteCommand byte sequences
        private val CMD_FOCUS_DOWN = byteArrayOf(0x01, 0x07)
        private val CMD_FOCUS_UP = byteArrayOf(0x01, 0x06)
        private val CMD_SHUTTER_DOWN = byteArrayOf(0x01, 0x09)
        private val CMD_SHUTTER_UP = byteArrayOf(0x01, 0x08)
        private val CMD_RECORD_DOWN = byteArrayOf(0x01, 0x0F)
        private val CMD_RECORD_UP = byteArrayOf(0x01, 0x0E)
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var bluetoothGatt: BluetoothGatt? = null
    private var remoteCmdChar: BluetoothGattCharacteristic? = null
    private var locationInfoChar: BluetoothGattCharacteristic? = null
    private var isBleReady = false
    private var isRecording = false
    private var activeScanner: BluetoothLeScanner? = null
    private var activeScanCallback: ScanCallback? = null
    private var scanTimeout: Runnable? = null

    private fun hasBluetoothConnectPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.BLUETOOTH_CONNECT
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun hasBluetoothScanPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.BLUETOOTH_SCAN
            ) == PackageManager.PERMISSION_GRANTED
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun requestMissingBlePermissions(call: PluginCall, callbackName: String): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            (!hasBluetoothScanPermission() || !hasBluetoothConnectPermission())
        ) {
            requestPermissionForAlias("bluetooth", call, callbackName)
            return true
        }
        if (!hasBluetoothScanPermission()) {
            requestPermissionForAlias("location", call, callbackName)
            return true
        }
        return false
    }

    @PluginMethod
    fun getPlatformInfo(call: PluginCall) {
        val ret = JSObject()
        ret.put("platform", "android")
        ret.put("version", Build.VERSION.RELEASE ?: "unknown")
        ret.put("bleConnected", isBleReady)
        ret.put("hasSdTree", getSavedSdTreeUri() != null)
        call.resolve(ret)
    }

    // -------------------------------------------------------------------------
    // 1. USB Host (Sony Vendor ID 0x054C)
    // -------------------------------------------------------------------------
    @PluginMethod
    fun detectSonyUsb(call: PluginCall) {
        val usbManager = context.getSystemService(Context.USB_SERVICE) as UsbManager
        val list = JSArray()
        for (device in usbManager.deviceList.values) {
            if (device.vendorId == SONY_VENDOR_ID) {
                val obj = JSObject()
                obj.put("vendorId", device.vendorId)
                obj.put("productId", device.productId)
                obj.put("productName", device.productName ?: "Sony ILCE-6700")
                obj.put("hasPermission", usbManager.hasPermission(device))
                list.put(obj)
            }
        }
        val ret = JSObject()
        ret.put("found", list.length() > 0)
        ret.put("devices", list)
        call.resolve(ret)
    }

    @PluginMethod
    fun requestSonyUsbPermission(call: PluginCall) {
        val usbManager = context.getSystemService(Context.USB_SERVICE) as UsbManager
        val sonyDevice = usbManager.deviceList.values.firstOrNull { it.vendorId == SONY_VENDOR_ID }
        if (sonyDevice == null) {
            call.reject("未检测到通过 USB-C 连接的索尼相机")
            return
        }
        if (usbManager.hasPermission(sonyDevice)) {
            val ret = JSObject()
            ret.put("granted", true)
            ret.put("productName", sonyDevice.productName ?: "Sony ILCE-6700")
            call.resolve(ret)
            return
        }

        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val permIntent = PendingIntent.getBroadcast(
            context,
            0,
            Intent(ACTION_USB_PERMISSION).setPackage(context.packageName),
            flags
        )
        usbManager.requestPermission(sonyDevice, permIntent)

        val ret = JSObject()
        ret.put("requested", true)
        ret.put("productName", sonyDevice.productName ?: "Sony ILCE-6700")
        call.resolve(ret)
    }

    // -------------------------------------------------------------------------
    // 2. Sony BLE Remote Control & Location Info Link
    // -------------------------------------------------------------------------
    @SuppressLint("MissingPermission")
    @PluginMethod
    fun listPairedBluetoothCameras(call: PluginCall) {
        if (!hasBluetoothConnectPermission()) {
            call.reject("缺少蓝牙连接权限，请在系统设置中授权附近设备权限")
            return
        }
        val btManager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter: BluetoothAdapter? = btManager?.adapter
        if (adapter == null || !adapter.isEnabled) {
            call.reject("请先开启手机蓝牙")
            return
        }

        val devices = JSArray()
        for (device: BluetoothDevice in adapter.bondedDevices.orEmpty()) {
            val obj = JSObject()
            obj.put("name", device.name ?: "未知蓝牙设备")
            obj.put("address", device.address)
            devices.put(obj)
        }
        val ret = JSObject()
        ret.put("devices", devices)
        call.resolve(ret)
    }

    @PluginMethod
    fun scanSonyBleCameras(call: PluginCall) {
        if (requestMissingBlePermissions(call, "sonyBleScanPermissionsCallback")) return
        startSonyBleScan(call)
    }

    @PermissionCallback
    private fun sonyBleScanPermissionsCallback(call: PluginCall) {
        if (!hasBluetoothScanPermission() || !hasBluetoothConnectPermission()) {
            call.reject("需要附近设备权限才能搜索索尼相机")
            return
        }
        startSonyBleScan(call)
    }

    @SuppressLint("MissingPermission")
    private fun startSonyBleScan(call: PluginCall) {
        val adapter = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
        if (adapter == null || !adapter.isEnabled) {
            call.reject("请先开启手机蓝牙")
            return
        }
        val scanner = adapter.bluetoothLeScanner
        if (scanner == null) {
            call.reject("当前手机无法启动 BLE 扫描")
            return
        }
        if (activeScanCallback != null) {
            call.reject("BLE 扫描已在进行中")
            return
        }

        val found = linkedMapOf<String, JSObject>()
        val finished = AtomicBoolean(false)
        lateinit var callback: ScanCallback
        lateinit var timeout: Runnable
        val finishScan: (String?) -> Unit = { error ->
            if (finished.compareAndSet(false, true)) {
                mainHandler.removeCallbacks(timeout)
                try {
                    scanner.stopScan(callback)
                } catch (_: SecurityException) {
                    // The scan has already ended or permission was revoked.
                } catch (_: IllegalArgumentException) {
                    // The platform may report a failed scan before registering its callback.
                }
                activeScanner = null
                activeScanCallback = null
                scanTimeout = null
                if (error != null) {
                    call.reject(error)
                } else {
                    val devices = JSArray()
                    synchronized(found) {
                        found.values.forEach { devices.put(it) }
                    }
                    val ret = JSObject()
                    ret.put("devices", devices)
                    call.resolve(ret)
                }
            }
        }
        timeout = Runnable { finishScan(null) }
        callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val manufacturerData = result.scanRecord
                    ?.getManufacturerSpecificData(SONY_COMPANY_ID) ?: return
                if (manufacturerData.size < 6 ||
                    manufacturerData[0].toInt() and 0xFF != SONY_CAMERA_AD_TYPE ||
                    manufacturerData[1].toInt() != 0
                ) return

                val device = result.device
                val modelCode = String(manufacturerData.copyOfRange(4, 6), Charsets.US_ASCII)
                    .trim()
                val name = device.name?.takeIf { it.isNotBlank() }
                    ?: result.scanRecord?.deviceName?.takeIf { it.isNotBlank() }
                    ?: if (modelCode.isNotBlank()) "Sony 相机 ($modelCode)" else "Sony 相机"
                val item = JSObject()
                item.put("name", name)
                item.put("address", device.address)
                item.put("paired", device.bondState == BluetoothDevice.BOND_BONDED)
                item.put("modelCode", modelCode)
                synchronized(found) {
                    found[device.address] = item
                }
            }

            override fun onScanFailed(errorCode: Int) {
                mainHandler.post { finishScan("BLE 扫描失败 (error=$errorCode)") }
            }
        }

        val filter = ScanFilter.Builder()
            .setManufacturerData(
                SONY_COMPANY_ID,
                byteArrayOf(SONY_CAMERA_AD_TYPE.toByte(), 0x00),
                byteArrayOf(0xFF.toByte(), 0xFF.toByte())
            )
            .build()
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()
        activeScanner = scanner
        activeScanCallback = callback
        scanTimeout = timeout
        try {
            scanner.startScan(listOf(filter), settings, callback)
            mainHandler.postDelayed(timeout, 12_000)
        } catch (e: Exception) {
            finishScan("无法启动 BLE 扫描: ${e.message}")
        }
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    fun connectSonyBle(call: PluginCall) {
        if (!hasBluetoothConnectPermission()) {
            requestPermissionForAlias("bluetooth", call, "sonyBleConnectPermissionsCallback")
            return
        }
        connectSonyBleWithPermission(call)
    }

    @PermissionCallback
    private fun sonyBleConnectPermissionsCallback(call: PluginCall) {
        if (!hasBluetoothConnectPermission()) {
            call.reject("需要附近设备权限才能连接索尼相机")
            return
        }
        connectSonyBleWithPermission(call)
    }

    @SuppressLint("MissingPermission")
    private fun connectSonyBleWithPermission(call: PluginCall) {
        val address = call.getString("address") ?: run {
            call.reject("Missing Bluetooth device address")
            return
        }
        val btManager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter = btManager?.adapter ?: run {
            call.reject("蓝牙不可用")
            return
        }
        if (!adapter.isEnabled) {
            call.reject("请先开启手机蓝牙")
            return
        }

        try {
            val device = adapter.getRemoteDevice(address)
            if (device.bondState != BluetoothDevice.BOND_BONDED) {
                if (device.bondState == BluetoothDevice.BOND_BONDING) {
                    call.reject("正在与 ${device.name ?: "Sony 相机"} 配对，请先确认手机和相机上的配对提示。")
                    return
                }
                if (device.createBond()) {
                    call.reject("已发起与 ${device.name ?: "Sony 相机"} 的配对。请确认手机和相机上的配对提示，然后再次点击连接。")
                } else {
                    call.reject("无法发起蓝牙配对。请在相机上打开 Bluetooth Rmt Ctrl 和 Pairing 后重试。")
                }
                return
            }

            bluetoothGatt?.close()
            remoteCmdChar = null
            locationInfoChar = null
            isBleReady = false

            val settled = AtomicBoolean(false)
            val connectionTimeout = Runnable {
                if (settled.compareAndSet(false, true)) {
                    bluetoothGatt?.close()
                    bluetoothGatt = null
                    remoteCmdChar = null
                    locationInfoChar = null
                    isBleReady = false
                    call.reject("连接相机超时。请让相机保持在 Bluetooth Pairing 页面后重试。")
                }
            }
            bluetoothGatt = device.connectGatt(
                context,
                false,
                object : BluetoothGattCallback() {
                    override fun onConnectionStateChange(
                        gatt: BluetoothGatt,
                        status: Int,
                        newState: Int
                    ) {
                        if (gatt !== bluetoothGatt) {
                            gatt.close()
                            return
                        }
                        if (newState == BluetoothProfile.STATE_CONNECTED) {
                            if (status != BluetoothGatt.GATT_SUCCESS || !gatt.discoverServices()) {
                                mainHandler.post {
                                    if (settled.compareAndSet(false, true)) {
                                        mainHandler.removeCallbacks(connectionTimeout)
                                        gatt.close()
                                        bluetoothGatt = null
                                        call.reject("已连接蓝牙设备，但服务发现未启动 (status=$status)")
                                    }
                                }
                            }
                        } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                            mainHandler.post {
                                val wasReady = isBleReady
                                isBleReady = false
                                remoteCmdChar = null
                                locationInfoChar = null
                                if (settled.compareAndSet(false, true)) {
                                    mainHandler.removeCallbacks(connectionTimeout)
                                    gatt.close()
                                    bluetoothGatt = null
                                    call.reject("BLE 连接已断开 (status=$status)")
                                } else if (wasReady) {
                                    gatt.close()
                                    bluetoothGatt = null
                                    val event = JSObject()
                                    event.put("status", status)
                                    notifyListeners("sonyBleDisconnected", event)
                                }
                            }
                        }
                    }

                    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
                        mainHandler.post {
                            if (gatt !== bluetoothGatt || settled.get()) return@post
                            if (status != BluetoothGatt.GATT_SUCCESS) {
                                if (settled.compareAndSet(false, true)) {
                                    mainHandler.removeCallbacks(connectionTimeout)
                                    gatt.close()
                                    bluetoothGatt = null
                                    call.reject("BLE 服务发现失败 (status=$status)")
                                }
                                return@post
                            }

                            val remoteSvc = gatt.getService(UUID_REMOTE_SERVICE)
                            val commandChar = remoteSvc?.getCharacteristic(UUID_REMOTE_CMD)
                            if (commandChar == null ||
                                commandChar.properties and BluetoothGattCharacteristic.PROPERTY_WRITE == 0
                            ) {
                                if (settled.compareAndSet(false, true)) {
                                    mainHandler.removeCallbacks(connectionTimeout)
                                    gatt.close()
                                    bluetoothGatt = null
                                    call.reject("相机未提供遥控服务。请确认相机的 Bluetooth Rmt Ctrl 已开启，并使用 Pairing 配对。")
                                }
                                return@post
                            }

                            remoteCmdChar = commandChar
                            val locSvc = gatt.getService(UUID_LOCATION_SERVICE)
                            locationInfoChar = locSvc?.getCharacteristic(UUID_LOCATION_INFO)
                            isBleReady = true
                            if (settled.compareAndSet(false, true)) {
                                mainHandler.removeCallbacks(connectionTimeout)
                                val ret = JSObject()
                                ret.put("connected", true)
                                ret.put("hasRemote", true)
                                ret.put("hasLocation", locationInfoChar != null)
                                ret.put("name", device.name ?: "Sony α6700")
                                call.resolve(ret)
                            }
                        }
                    }
                },
                BluetoothDevice.TRANSPORT_LE
            )
            mainHandler.postDelayed(connectionTimeout, 20_000)
        } catch (e: Exception) {
            call.reject("BLE 连接失败: ${e.message}")
        }
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    fun disconnectSonyBle(call: PluginCall) {
        bluetoothGatt?.disconnect()
        bluetoothGatt?.close()
        bluetoothGatt = null
        remoteCmdChar = null
        locationInfoChar = null
        isBleReady = false
        isRecording = false
        val ret = JSObject()
        ret.put("disconnected", true)
        call.resolve(ret)
    }

    @SuppressLint("MissingPermission")
    private fun writeRemoteCommand(cmd: ByteArray): Boolean {
        val gatt = bluetoothGatt ?: return false
        val ch = remoteCmdChar ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            gatt.writeCharacteristic(
                ch,
                cmd,
                BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
            ) == 0
        } else {
            @Suppress("DEPRECATION")
            ch.value = cmd
            @Suppress("DEPRECATION")
            gatt.writeCharacteristic(ch)
        }
    }

    @PluginMethod
    fun triggerSonyBleShutter(call: PluginCall) {
        if (!hasBluetoothConnectPermission() || remoteCmdChar == null) {
            call.reject("BLE 远程快门未连接或未在相机菜单开启 Bluetooth Rmt Ctrl")
            return
        }
        // Standard Sony half-press -> full-press -> release sequence
        if (!writeRemoteCommand(CMD_FOCUS_DOWN)) {
            call.reject("相机拒绝快门指令，请确认已配对且遥控功能已开启")
            return
        }
        mainHandler.postDelayed({ writeRemoteCommand(CMD_SHUTTER_DOWN) }, 140)
        mainHandler.postDelayed({ writeRemoteCommand(CMD_FOCUS_UP) }, 290)
        mainHandler.postDelayed({ writeRemoteCommand(CMD_SHUTTER_UP) }, 380)

        val ret = JSObject()
        ret.put("triggered", true)
        call.resolve(ret)
    }

    @PluginMethod
    fun triggerSonyBleRecord(call: PluginCall) {
        if (!hasBluetoothConnectPermission() || remoteCmdChar == null) {
            call.reject("BLE 录像控制未连接")
            return
        }
        if (!writeRemoteCommand(CMD_RECORD_DOWN)) {
            call.reject("相机拒绝录像指令，请确认已配对且遥控功能已开启")
            return
        }
        mainHandler.postDelayed({ writeRemoteCommand(CMD_RECORD_UP) }, 160)
        isRecording = !isRecording

        val ret = JSObject()
        ret.put("recording", isRecording)
        call.resolve(ret)
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    fun pushSonyBleGps(call: PluginCall) {
        if (!hasBluetoothConnectPermission() || locationInfoChar == null || bluetoothGatt == null) {
            call.reject("BLE 位置服务 (DD11) 未就绪，请先在相机开启位置信息关联并完成配对")
            return
        }
        val lat = call.getDouble("latitude") ?: 0.0
        val lng = call.getDouble("longitude") ?: 0.0

        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"))
        val latInt = (lat * 10_000_000.0).toInt()
        val lngInt = (lng * 10_000_000.0).toInt()

        // Compact Sony Location Info packet (29 bytes baseline payload)
        val buf = ByteBuffer.allocate(29).order(ByteOrder.BIG_ENDIAN)
        buf.put(0x00) // header flags
        buf.put(0x01) // fixed data type
        buf.put(0x01) // timezone enabled
        buf.putInt(latInt)
        buf.putInt(lngInt)
        buf.putShort(cal.get(Calendar.YEAR).toShort())
        buf.put((cal.get(Calendar.MONTH) + 1).toByte())
        buf.put(cal.get(Calendar.DAY_OF_MONTH).toByte())
        buf.put(cal.get(Calendar.HOUR_OF_DAY).toByte())
        buf.put(cal.get(Calendar.MINUTE).toByte())
        buf.put(cal.get(Calendar.SECOND).toByte())
        while (buf.hasRemaining()) buf.put(0x00)

        val payload = buf.array()
        val gatt = bluetoothGatt!!
        val ch = locationInfoChar!!
        val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            gatt.writeCharacteristic(ch, payload, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == 0
        } else {
            @Suppress("DEPRECATION")
            ch.value = payload
            @Suppress("DEPRECATION")
            gatt.writeCharacteristic(ch)
        }

        val ret = JSObject()
        ret.put("sent", ok)
        ret.put("latitude", lat)
        ret.put("longitude", lng)
        call.resolve(ret)
    }

    // -------------------------------------------------------------------------
    // 3. MediaStore Gallery Save (Pictures/AlphaLink6700/)
    // -------------------------------------------------------------------------
    @PluginMethod
    fun saveImageToGallery(call: PluginCall) {
        val base64Input = call.getString("base64") ?: run {
            call.reject("Missing base64 image data")
            return
        }
        val rawFilename = call.getString("filename") ?: "AlphaLink_${System.currentTimeMillis()}.jpg"
        val filename = File(rawFilename).name.ifBlank { "AlphaLink_${System.currentTimeMillis()}.jpg" }
        val rawAlbum = call.getString("album") ?: "AlphaLink6700"
        val album = rawAlbum.replace(Regex("[^A-Za-z0-9_-]"), "").ifBlank { "AlphaLink6700" }

        try {
            val cleanBase64 = base64Input.substringAfter("base64,", base64Input)
            val bytes = Base64.decode(cleanBase64, Base64.DEFAULT)

            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, filename)
                put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/$album")
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
            }

            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("Failed to create MediaStore record")

            resolver.openOutputStream(uri)?.use { stream ->
                stream.write(bytes)
                stream.flush()
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            }

            val ret = JSObject()
            ret.put("saved", true)
            ret.put("uri", uri.toString())
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("Failed to save image: ${e.message}")
        }
    }

    // -------------------------------------------------------------------------
    // 4. Android SAF Removable SD Card Writer (/PRIVATE/SONY/PRO/LUT/)
    // -------------------------------------------------------------------------
    private fun getSavedSdTreeUri(): Uri? {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_SD_TREE_URI, null) ?: return null
        return try {
            Uri.parse(raw)
        } catch (_: Exception) {
            null
        }
    }

    @PluginMethod
    fun pickSdCardLutFolder(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getSavedSdTreeUri()?.let { putExtra(DocumentsContract.EXTRA_INITIAL_URI, it) }
            }
        }
        startActivityForResult(call, intent, "handleSdTreeResult")
    }

    @ActivityCallback
    private fun handleSdTreeResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            call.reject("已取消 SD 卡目录授权")
            return
        }
        val uri = result.data?.data ?: run {
            call.reject("未获取到有效目录 URI")
            return
        }
        try {
            val takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            context.contentResolver.takePersistableUriPermission(uri, takeFlags)
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_SD_TREE_URI, uri.toString())
                .apply()

            val ret = JSObject()
            ret.put("authorized", true)
            ret.put("uri", uri.toString())
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("保存 SD 卡授权失败: ${e.message}")
        }
    }

    @PluginMethod
    fun writeLutToSdCard(call: PluginCall) {
        val rawFilename = call.getString("filename") ?: "AlphaLink_LUT.cube"
        val filename = File(rawFilename).name.ifBlank { "AlphaLink_LUT.cube" }
        val content = call.getString("content") ?: run {
            call.reject("Missing .cube content")
            return
        }

        // First try authorized SAF removable SD card tree URI
        val treeUri = getSavedSdTreeUri()
        if (treeUri != null) {
            try {
                val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
                if (rootDoc != null && rootDoc.canWrite()) {
                    var target = rootDoc
                    // Ensure /PRIVATE/SONY/PRO/LUT/ exists only if user picked card root
                    val currentName = (rootDoc.name ?: "").uppercase()
                    if (currentName != "LUT") {
                        for (seg in listOf("PRIVATE", "SONY", "PRO", "LUT")) {
                            target = target?.findFile(seg) ?: target?.createDirectory(seg)
                        }
                    }
                    val existing = target?.findFile(filename)
                    val outDoc = existing ?: target?.createFile("application/octet-stream", filename)
                    if (outDoc != null) {
                        context.contentResolver.openOutputStream(outDoc.uri, "wt")?.use { stream ->
                            stream.write(content.toByteArray(Charsets.UTF_8))
                            stream.flush()
                        }
                        val ret = JSObject()
                        ret.put("saved", true)
                        ret.put("mode", "saf-sd")
                        ret.put("path", outDoc.uri.toString())
                        call.resolve(ret)
                        return
                    }
                }
            } catch (_: Exception) {
                // Fall back to app-scoped external storage
            }
        }

        // Fallback: app-scoped external storage mirroring /PRIVATE/SONY/PRO/LUT/
        try {
            val baseDir = context.getExternalFilesDir(null)
                ?: throw IllegalStateException("External storage is not available")
            val dir = File(baseDir, "PRIVATE/SONY/PRO/LUT")
            if (!dir.exists()) dir.mkdirs()
            val outFile = File(dir, filename)
            if (!outFile.canonicalPath.startsWith(dir.canonicalPath + File.separator)) {
                call.reject("Invalid LUT filename")
                return
            }
            FileOutputStream(outFile).use { it.write(content.toByteArray(Charsets.UTF_8)) }

            val ret = JSObject()
            ret.put("saved", true)
            ret.put("mode", "app-storage")
            ret.put("path", outFile.absolutePath)
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("Failed to write LUT: ${e.message}")
        }
    }

    override fun handleOnDestroy() {
        mainHandler.removeCallbacksAndMessages(null)
        activeScanCallback?.let { callback ->
            try {
                activeScanner?.stopScan(callback)
            } catch (_: SecurityException) {
                // Permission may have been revoked while the plugin was active.
            }
        }
        activeScanner = null
        activeScanCallback = null
        scanTimeout = null
        bluetoothGatt?.close()
        bluetoothGatt = null
        super.handleOnDestroy()
    }
}
