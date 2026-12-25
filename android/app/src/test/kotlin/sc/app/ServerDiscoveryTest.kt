package sc.app

import com.sun.net.httpserver.HttpServer
import java.io.IOException
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class ServerDiscoveryTest {
    @Test fun checksOnlyPublicStateAndKeepsTheVerifiedPath() {
        val requests = CopyOnWriteArrayList<String>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { exchange ->
            exchange.use {
                requests.add("${it.requestMethod} ${it.requestURI.path}")
                val response = when (it.requestURI.path) {
                    "/planner/api/auth/state" -> """{"setup":false,"signups":false,"user":null}"""
                    "/other/api/auth/state" -> """{"signups":true}"""
                    else -> "<html>Sign in</html>"
                }.toByteArray()
                it.sendResponseHeaders(200, response.size.toLong())
                it.responseBody.write(response)
            }
        }
        server.start()
        try {
            val api = Api { null }
            val host = "http://127.0.0.1:${server.address.port}"
            assertEquals("$host/planner/", runBlocking { api.find(" $host/planner/ ").toString() })
            for (path in listOf("/other", "/portal", "/planner?x=1", "/planner#fragment")) {
                assertThrows(IOException::class.java) { runBlocking { api.find(host + path) } }
            }
            assertEquals(listOf("GET /planner/api/auth/state", "GET /other/api/auth/state", "GET /portal/api/auth/state"), requests)
        } finally {
            server.stop(0)
        }
    }
}
