package com.catchphish.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.core.os.LocaleListCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {
    private val client = OkHttpClient.Builder()
        .callTimeout(4, TimeUnit.SECONDS)
        .build()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val sharedText = intent?.getStringExtra(Intent.EXTRA_TEXT) ?: intent?.dataString ?: ""

        setContent {
            MaterialTheme {
                CatchPhishScreen(initialQuery = sharedText)
            }
        }
    }

    @Composable
    fun CatchPhishScreen(initialQuery: String) {
        var query by remember { mutableStateOf(initialQuery) }
        var score by remember { mutableStateOf<Int?>(null) }
        var verdict by remember { mutableStateOf("") }
        var offline by remember { mutableStateOf(false) }
        var backendUrl by remember { mutableStateOf("http://10.0.2.2:8000") }
        val scope = rememberCoroutineScope()

        Scaffold(
            bottomBar = {
                NavigationBar {
                    NavigationBarItem(selected = true, onClick = {}, icon = {}, label = { Text("Search") })
                    NavigationBarItem(selected = false, onClick = {}, icon = {}, label = { Text("History") })
                    NavigationBarItem(selected = false, onClick = {}, icon = {}, label = { Text("Settings") })
                }
            }
        ) { pad ->
            Column(modifier = Modifier.padding(pad).padding(16.dp).fillMaxSize()) {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    label = { Text("URL, domain, SMS, or call transcript") },
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                Button(onClick = {
                    scope.launch {
                        val res = scanInput(backendUrl, query)
                        score = res.first
                        verdict = res.second
                        offline = res.third
                    }
                }) {
                    Text("Check")
                }
                Spacer(Modifier.height(16.dp))
                score?.let { s ->
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Text("Risk Score: $s/100 ($verdict)", style = MaterialTheme.typography.titleMedium)
                            if (offline) Text("Offline check", color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
                Spacer(Modifier.height(16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("en", "hi", "ur", "es").forEach { code ->
                        OutlinedButton(onClick = {
                            AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(code))
                        }) { Text(code.uppercase()) }
                    }
                }
            }
        }
    }

    private suspend fun scanInput(baseUrl: String, input: String): Triple<Int, String, Boolean> =
        withContext(Dispatchers.IO) {
            try {
                val payload = JSONObject().put("page_url", input).put("context", "android").toString()
                val req = Request.Builder()
                    .url("${baseUrl.trimEnd('/')}/api/scan/")
                    .post(payload.toRequestBody("application/json".toMediaType()))
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    val s = json.optInt("risk_score", 0)
                    val v = when {
                        s <= 39 -> "SAFE"
                        s <= 80 -> "SUSPICIOUS"
                        else -> "DANGEROUS"
                    }
                    Triple(s, v, false)
                }
            } catch (_: Exception) {
                val s = if (input.startsWith("http://")) 45 else 15
                val v = if (s <= 39) "SAFE" else "SUSPICIOUS"
                Triple(s, v, true)
            }
        }
}
