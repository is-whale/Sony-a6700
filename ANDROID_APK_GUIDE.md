# AlphaLink 6700 — 自研全能安卓 APK 构建与原生协议集成指南

> **重要说明（APK vs 相机固件）**：
> - **安卓应用安装包（`.apk`）**：可以！你可以在本地 **Ubuntu 22.04** 命令行或 **GitHub Actions** 直接编译出真实可安装的 `app-debug.apk`。
> - **索尼 α6700 相机机身固件**：闭源加密二进制文件，无法自行编译刷机。

---

## 一、当前 APK 已内置的真实原生能力（编译即用）

内置插件 `android-native/AlphaLinkSonyBridgePlugin.kt` 已集成以下**真实 Android 原生接口**：

| 模块 | 状态 | 原生实现 |
| :--- | :--- | :--- |
| **索尼 BLE 远程快门 & 录像** | ✅ 已写好 | 标准 Service `8000FF00` / Char `FF01`（半按对焦 `01 06/07`、全按快门 `01 08/09`、录像键 `01 14/0F`） |
| **索尼 BLE GPS 位置写入** | ✅ 已写好 | 标准 Service `8000DD00` / Char `DD11`（29 字节 UTC + 经纬度基础载荷） |
| **USB-C 索尼机身检测 & 授权** | ✅ 已写好 | Android `UsbManager` 识别 VendorID `0x054C` 并请求用户授权 |
| **系统相册高清成片直存** | ✅ 已写好 | `MediaStore` 写入 `Pictures/AlphaLink6700/` |
| **SD 卡真实目录写入（SAF）** | ✅ 已写好 | `ACTION_OPEN_DOCUMENT_TREE` 授权后直写 `/PRIVATE/SONY/PRO/LUT/` |
| **HDMI 采集卡实时监看** | ✅ 已写好 | 前端 `getUserMedia` UVC 采集 + 波形图/斑马纹/峰值对焦/假色/3D LUT |

---

## 二、Ubuntu 22.04 本地命令行编译 APK（无需 Android Studio）

### 1. 安装基础环境（JDK 21 + Node.js 24）

```bash
sudo apt update
sudo apt install -y openjdk-21-jdk unzip curl git python3

# 如未安装 Node.js 24
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v && java -version
```

### 2. 安装 Android Command-line Tools

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
mkdir -p "$ANDROID_HOME/cmdline-tools"

curl -o /tmp/cmdline-tools.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
unzip -q /tmp/cmdline-tools.zip -d "$ANDROID_HOME/cmdline-tools"
mv "$ANDROID_HOME/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"

export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"

yes | sdkmanager --licenses
sdkmanager "platform-tools" "platforms;android-37" "build-tools;37.0.0"
```

### 3. 构建 Web、初始化 Capacitor Android 并注入原生插件

```bash
npm ci
npm run build

npm install @capacitor/core@9.2.1 @capacitor/android@9.2.1
npm install -D @capacitor/cli@9.2.1
npx cap add android
npx cap sync android

# 复制 Kotlin 插件并自动补齐 documentfile 依赖与 BLE/USB/Location 权限
mkdir -p android/app/src/main/java/com/alphalink/a6700
find android/app/src/main/java -type f -name MainActivity.java -delete
cp android-native/AlphaLinkSonyBridgePlugin.kt android/app/src/main/java/com/alphalink/a6700/
cp android-native/MainActivity.kt android/app/src/main/java/com/alphalink/a6700/

python3 -c '
gp = "android/app/build.gradle"
gs = open(gp, encoding="utf-8").read()
if "androidx.documentfile:documentfile" not in gs:
    gs = gs.replace("dependencies {", "dependencies {\n    implementation \"androidx.documentfile:documentfile:1.0.1\"", 1)
open(gp, "w", encoding="utf-8").write(gs)

mp = "android/app/src/main/AndroidManifest.xml"
ms = open(mp, encoding="utf-8").read()
if "usesCleartextTraffic" not in ms:
    ms = ms.replace("<application", "<application android:usesCleartextTraffic=\"true\"", 1)
perms = [
    "    <uses-permission android:name=\"android.permission.BLUETOOTH\" android:maxSdkVersion=\"30\" />",
    "    <uses-permission android:name=\"android.permission.BLUETOOTH_ADMIN\" android:maxSdkVersion=\"30\" />",
    "    <uses-permission android:name=\"android.permission.BLUETOOTH_SCAN\" android:usesPermissionFlags=\"neverForLocation\" />",
    "    <uses-permission android:name=\"android.permission.BLUETOOTH_CONNECT\" />",
    "    <uses-permission android:name=\"android.permission.ACCESS_FINE_LOCATION\" />",
    "    <uses-permission android:name=\"android.permission.ACCESS_COARSE_LOCATION\" />",
    "    <uses-feature android:name=\"android.hardware.usb.host\" android:required=\"false\" />",
]
missing = [p for p in perms if p.strip() not in ms]
if missing:
    ms = ms.replace("</manifest>", "\n".join(missing) + "\n</manifest>", 1)
open(mp, "w", encoding="utf-8").write(ms)
'
```

Capacitor 9.2.1 generates an Android project targeting API 37 (Android 17), with a minimum supported API of 26. The Honor Magic 6 running Android 17 is within that target; device-specific behavior has not been tested on Honor hardware.

### 4. 编译并安装 APK

```bash
cd android
chmod +x gradlew
./gradlew assembleDebug

# 生成路径：android/app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

### 5. 首次连接 Sony α6700

1. 在相机 `网络 → 蓝牙` 中开启 **蓝牙功能** 和 **Bluetooth Rmt Ctrl**，再打开 **配对** 页面。
2. 在手机系统提示中允许 AlphaLink 使用“附近设备”；保持相机停留在配对页面。
3. 在 App 中点击“连接 α6700”。若手机或相机出现配对确认，分别确认；相机弹出确认时按 **OK**。
4. 配对完成后再次点击连接。只有发现相机遥控 GATT 服务后，App 才显示 BLE 已连接。

如果相机没有出现在扫描结果中，请让相机继续停留在配对页面，并检查手机蓝牙和“附近设备”权限。BLE 连接提供快门/录像遥控；当前电量、存储等其他机身参数仍是演示数据。

---

## 三、方式二：GitHub Actions 一键云端打包

推送源码到 GitHub → 打开仓库 **Actions** → 运行 **Build Android APK (AlphaLink 6700)** → 下载 `AlphaLink-6700-Android-APK` 解压获得 `app-debug.apk`。

---

## 四、进阶路线：完整替换官方控机与无线导图

> **两个重要硬件/官方限制**：
> 1. **Sony Camera Remote SDK** 仅提供 Windows / macOS / Linux 库，**不直接支持 Android**。
> 2. **α6700 机身固件没有内置 FTP 客户端**（不像 α7 IV / α1），不能直推 FTP 到手机。

### 路线 A：USB-C 有线控机与 RAW 拉取（推荐，最稳定）
使用开源 **`libgphoto2` ≥ 2.5.32**（已收录 `ILCE-6700`）：
1. 在 Ubuntu 22.04 安装 Android NDK r26+，为 `arm64-v8a` 交叉编译 `libusb` + `libgphoto2`（输出 `libgphoto2.so` 与 JNI 封装）。
2. 在 `AlphaLinkSonyBridgePlugin.kt` 中调用 `usbManager.openDevice(sonyDevice).fileDescriptor`，将 USB 文件描述符传给 JNI 层 `libusb_wrap_sys_device`。
3. 通过 `gp_camera_capture` / `gp_camera_file_get` / `gp_camera_capture_preview` 暴露快门、参数、缩略图与 RAW 下载到 `src/lib/nativeBridge.ts`。

### 路线 B：Wi-Fi 无线传图（免云端）
参考开源项目 **`SonyPhotoTransfer`**（如 `Hi-archers/Sony-Photo-Transfer`）与 **`falk0069/sony-pm-alt`** 的 SSDP 发现 + PTP/IP 握手协议，在 Kotlin 协程里建立局域网 Socket，把拉取到的缩略图与 JPEG/ARW 直接交给前端图库与水印工坊。

### 路线 C：BLE 进阶配对细节
本工程已内置 `Staacks/alpharemote` 与 `Saschl/alpha-gps` 验证过的 Service/Characteristic UUID。首次在 α6700 上使用前，请进入相机菜单：
- `网络 → 蓝牙 → 蓝牙功能`：开
- `蓝牙遥控`：开（用于快门/录像）
- `位置信息关联`：开（用于 GPS 自动打标）
