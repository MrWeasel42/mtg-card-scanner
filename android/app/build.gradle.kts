plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.mrweasel.mtgscanner"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.mrweasel.mtgscanner"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "dev"
        resourceConfigurations += listOf("en")                  // the app is in English: leave out the libraries' 80 other languages
        ndk { abiFilters += listOf("arm64-v8a") }        // phones only (Pixel 10 Pro etc.): about half the download size
    }

    // Fixed key so each new APK installs over the last one (sideload only; not a Play Store key).
    signingConfigs {
        create("sideload") {
            storeFile = file("sideload.keystore")
            storePassword = "mtgscanner"
            keyAlias = "sideload"
            keyPassword = "mtgscanner"
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true                          // leaves out library code nothing calls: half of the app's own code
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("sideload")
        }
        debug {
            signingConfig = signingConfigs.getByName("sideload")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    testOptions { unitTests { isIncludeAndroidResources = true; all { it.testLogging { exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL } } } }
}

// The Android that the screen tests run on. Fetched by Gradle, so it's cached and retried like everything else, not by the tests.
val testAndroid: Configuration by configurations.creating { isTransitive = false }
val testAndroidDir = layout.buildDirectory.dir("test-android")
val copyTestAndroid by tasks.registering(Copy::class) { from(testAndroid); into(testAndroidDir) }
tasks.withType<Test>().configureEach {
    dependsOn(copyTestAndroid)
    systemProperty("robolectric.offline", "true")
    systemProperty("robolectric.dependency.dir", testAndroidDir.get().asFile.path)
}

dependencies {
    testAndroid("org.robolectric:android-all-instrumented:15-robolectric-12650502-i7")
    val camerax = "1.4.1"
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.camera:camera-core:$camerax")
    implementation("androidx.camera:camera-camera2:$camerax")
    implementation("androidx.camera:camera-lifecycle:$camerax")
    implementation("androidx.camera:camera-view:$camerax")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.mlkit:text-recognition:16.0.1")       // on-phone OCR for the card scanner (offline)
    implementation("com.google.mlkit:genai-prompt:1.0.0")            // Gemini Nano (AICore) for rules answers
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")         // draws the scan screen without a phone
}

// The app's screens are the shared web app in /app (the same code as the web site), bundled into the APK.
val copyWebApp by tasks.registering(Copy::class) {
    from(rootProject.file("../app")) { exclude("node_modules/**", "dist/**", "api/**", "vendor/ocr/**", "js/scan/**", "build.mjs", "webdb.mjs", "package*.json", "vercel.json") }
    into(layout.buildDirectory.dir("webapp/app"))
}
android.sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("webapp"))
tasks.named("preBuild") { dependsOn(copyWebApp) }
