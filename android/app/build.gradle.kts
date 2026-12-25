import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

// Release builds are signed when keystore.properties (never committed) names a key; without it they stay unsigned.
val signing = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.reader().use(::load)
}

android {
    namespace = "sc.app"
    compileSdk { version = release(37) { minorApiLevel = 1 } }
    defaultConfig {
        applicationId = "io.github.syaltha0.shutdowncomplete"
        minSdk = 26
        targetSdk = 37
        versionCode = 2
        versionName = "0.2.0"
        androidResources.localeFilters += listOf("en", "tr")
    }
    // both languages come with every install: the app changes its language itself
    bundle { language { enableSplit = false } }
    buildFeatures { buildConfig = true }
    if (signing.containsKey("storeFile")) signingConfigs.create("release") {
        storeFile = file(signing.getProperty("storeFile"))
        storePassword = signing.getProperty("storePassword")
        keyAlias = signing.getProperty("keyAlias")
        keyPassword = signing.getProperty("keyPassword")
    }
    buildTypes {
        debug { applicationIdSuffix = ".debug" }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    lint {
        warningsAsErrors = true
        disable += setOf(
            "GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", // raised on purpose, not because lint saw a newer one
            "LocalContextGetResourceValueCall", "LocalContextResourcesRead", // read at the moment of a tap, never kept
            "PluralsCandidate", // "2 of 5 done" does not change with the number
            "StringFormatMatches", // the web's words take numbers and texts alike
            "DataExtractionRules", // backup is off altogether below Android 12
        )
    }
}

dependencies {
    testImplementation(libs.junit)
    implementation(project(":core"))
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.material3)
    implementation(libs.activity.compose)
    implementation(libs.lifecycle.compose)
    implementation(libs.core.ktx)
    implementation(libs.glance)
    implementation(libs.work)
    implementation(libs.coroutines.android)
    implementation(libs.okhttp)
}
