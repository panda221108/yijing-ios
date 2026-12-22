# 衣境 · iPhone 离线版

面向 iOS 16 及以上的 iPhone，竖屏使用。Swift 和 UIKit 负责应用窗口，系统 WKWebView 运行随包附带的衣橱界面。无需另装依赖、启动后端或配置 API 密钥。

## 只有 Windows 和 iPhone

工程自带 [GitHub Actions 工作流](.github/workflows/ios.yml)。三个选项都需要手动运行。模拟器检查和未签名的设备归档无需 Apple 开发者会员。要给自己的 iPhone 发 TestFlight 版本，需要有效的 Apple Developer Program 会员或相应团队权限。

### 先检查能否编译和启动

1. 使用你自己的 GitHub **私有**仓库，默认分支设为 `main`。将本目录的内容放在仓库根目录，确认根目录下有 `.github/workflows/ios.yml`、`ci`、`Yijing` 和 `Yijing.xcodeproj`。如使用压缩包，请先解压并保留点开头的隐藏目录。不要将整个原始项目或密钥文件上传。
2. 先在 GitHub 的 Billing and licensing 中核对 [Actions 可用额度和计费](https://docs.github.com/en/billing/concepts/product-billing/github-actions)。使用标准 macOS runner，模拟器任务限时 12 分钟，上传任务限时 20 分钟。额度用完可能收费或停跑。
3. 在仓库打开 **Actions → Yijing iPhone → Run workflow**，分支选 `main`，模式选 `simulator`。这会在云端 Mac 上编译、检查打包资源、创建全新的模拟器并启动应用。检查首页的五个导航按钮、六张示例图片和本地存储。完成后可在该次运行的 Artifacts 中下载 `Yijing-iPhone` 截图，截图保留三天。
4. 这一步不上传 Apple，模拟器产物不能在 iPhone 上安装。若检查失败，先查看运行日志和截图。官网说明见 [手动运行工作流](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)。

### 检查真机版能否编译

选择 `device` 模式会生成面向 iPhoneOS 的 Release 归档并检查 arm64 架构，限时 10 分钟。可在 Artifacts 下载 `Yijing-unsigned-iphoneos`，保留一天。里面的 `.xcarchive.zip` 包含程序和调试符号。这个模式不读取签名密钥，不上传 Apple。未签名产物无法直接安装到 iPhone。以后做 TestFlight 测试时会使用你自己的套装 ID 和递增版本号重新归档。

### 第一次配置 TestFlight

1. 用有权限的开发者账号在 Apple Developer [注册明确的 App ID](https://developer.apple.com/cn/help/account/identifiers/register-an-app-id)。为衣境选择唯一的 Bundle ID，记录团队的 Team ID。示例工程中的 `com.yijing.closet` 只用于本地默认值，云端发布时会覆盖。
2. 前往 [App Store Connect](https://appstoreconnect.apple.com/)，在「App」下[添加新 App 记录](https://developer.apple.com/cn/help/app-store-connect/create-an-app-record/add-a-new-app/)。选择 iOS、简体中文、上一步的套装 ID，SKU 可自行填写，例如 `YIJING-IOS-001`。若名称被占用，换用可用名称。
3. 由账户持有人按需开通 API 访问权限。在「用户和访问 → 集成 → App Store Connect API」[创建团队密钥](https://developer.apple.com/cn/help/app-store-connect/get-started/app-store-connect-api/)，保存 Key ID、Issuer ID 和只能下载一次的 `.p8`。所选职能需要允许相应的云管理分发签名、描述文件管理及上传构建操作。团队密钥的授权可能覆盖团队其他 App，务必限制仓库写权限。不要把密码、验证码或密钥发到聊天中。
4. 在私有仓库的 **Settings → Secrets and variables → Actions** 添加以下仓库级配置。不要写入源码、工作流输入或日志。

| 放置位置 | 名称 | 填写内容 |
| --- | --- | --- |
| Variables | `APPLE_TEAM_ID` | Apple 会员信息里的 10 位 Team ID |
| Variables | `IOS_BUNDLE_ID` | 与新建 App 记录一致的套装 ID |
| Secrets | `ASC_KEY_ID` | 团队密钥的 Key ID |
| Secrets | `ASC_ISSUER_ID` | 团队 API 的 Issuer ID，和 Team ID 不同 |
| Secrets | `ASC_PRIVATE_KEY` | 整个 .p8 文件原文，含首尾标记和换行 |

### 发给自己的 iPhone

1. 从 **Actions → Yijing iPhone → Run workflow** 选择 `main` 和 `testflight`。流程递增构建号，用 Xcode 归档并检查资源，然后请求 Apple 云签名并上传。只上传内部测试构建，不自动邀请他人或提交商店审核。上传成功后还要等待 Apple 处理。
2. 在 App Store Connect 的「App → 衣境 → TestFlight」查看处理结果。若出现「缺少合规信息」，按实际功能回答[出口合规问题](https://developer.apple.com/help/app-store-connect/test-a-beta-version/provide-export-compliance-information-for-beta-builds/)。
3. [创建内部测试群组](https://developer.apple.com/cn/help/app-store-connect/test-a-beta-version/add-internal-testers/)，把当前构建和自己的账号加入该群组。iPhone 安装 [TestFlight](https://apps.apple.com/app/testflight/id899247664)，通过邀请邮件接受并安装。每个测试构建有 90 天测试期。
4. Safari 与独立 App 分开存储。请保留网页端衣橱及导出的备份，当前离线版还没有备份导入入口。

Windows 上可用 Python 3 运行 `python ci/check_project.py` 检查项目。云端使用 [Xcode 26 或更新版本及 iOS 26 或更新 SDK](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a/)，设备最低系统仍为 iOS 16。

## 在 Mac 上试玩

1. 将整个 `ios` 目录复制到 Mac，用 Xcode 16 或更新版本打开 `Yijing.xcodeproj`。
2. 顶部方案选 **Yijing**，运行目标选一个已安装的 iPhone 模拟器，按 **⌘R**。模拟器用相册照片即可验证入库流程。
3. 如需在 iPhone 上运行，在 **Yijing → Signing & Capabilities** 选择自己的开发团队。如果标识符已被占用，把 `com.yijing.closet` 改为可用的唯一标识符，再选择已连接的 iPhone 并运行。

也可以在 Mac 的 `ios` 目录运行以下命令，仅检查模拟器构建。

```sh
xcodebuild -project Yijing.xcodeproj -scheme Yijing -configuration Debug \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

## 离线功能和限制

- 智能抠图使用随包的 MagicTouch 模型，首次选图才会启动。若设备无法在本地协议下启动 Web Worker 或 WebAssembly，可以在“精修”中手动去背。导入透明图会保留现有边缘。
- “编辑 / 抠图”可重新选图或修边。新单品另存一份压缩原图和蒙版，删除单品时一并清理。旧单品可重选相册原图。

- 首次打开即有六件示例单品，可查看 3D 模型、搭配衣物、记录穿搭。个人照片生成轻量立体预览，试穿使用本地拼贴。
- 「入库」通过系统图片选择器取图。「拍照」通过 HTML 的 `capture="environment"` 请求后置相机。请在真机验证相机，以系统弹出的选项为准。权限用途写在 `Yijing/Info.plist`。
- 衣橱和照片使用此应用的 WebKit 持久化存储和 IndexedDB。应用不上传照片，不与安卓或浏览器版同步。删除应用或清除其数据会丢失本地衣橱，请另存原始照片。
- Safari 网页版和安卓版可在「我的 → 衣橱备份与恢复」导出和合并本地文件。此 Swift 工程尚未接入系统文件导出，离线版会隐藏该入口。
- `Yijing/Web` 按文件夹原样打包。`WebAssets.swift` 只从此文件夹读取资源，固定入口为 `yijing://localhost/index.html`。更新页面时保留目录结构、入口来源和应用标识，以便继续访问原数据。

## 验收建议

开启飞行模式，旋转一件示例衣服，导入一张照片并保存一套穿搭。退出应用后重新打开，确认新衣服和穿搭仍然可见。用真机补测拍照、取消选择和拒绝相机权限。

Windows 静态检查只验证工程配置与资源。请以对应的云端编译记录、App Store Connect 处理结果和真机测试为准。
