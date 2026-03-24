import { Kafka, Producer, Consumer } from "kafkajs";

let kafkaInstance: Kafka | null = null;
let producer: Producer | null = null;
let consumer: Consumer | null = null;

export function getKafka(): Kafka {
  if (!kafkaInstance) {
    kafkaInstance = new Kafka({
      clientId: "yellowcard-payout",
      brokers: (process.env.KAFKA_BROKERS || "localhost:9092").split(","),
    });
  }

  return kafkaInstance;
}

export async function getProducer(): Promise<Producer> {
  if (!producer) {
    producer = getKafka().producer({
      allowAutoTopicCreation: true,
      idempotent: true,
    });
    await producer.connect();
    console.log("✓ Kafka producer connected");
  }

  return producer;
}

export async function getConsumer(groupId: string): Promise<Consumer> {
  if (!consumer) {
    consumer = getKafka().consumer({ groupId });
    await consumer.connect();
    console.log(`✓ Kafka consumer connected to group: ${groupId}`);
  }

  return consumer;
}

export async function publishEvent(
  topic: string,
  events: Array<{ key: string; value: string }>,
): Promise<void> {
  const prod = await getProducer();
  await prod.send({
    topic,
    messages: events,
    timeout: 10000,
  });
}

export async function disconnectKafka(): Promise<void> {
  if (producer) {
    await producer.disconnect();
    producer = null;
  }

  if (consumer) {
    await consumer.disconnect();
    consumer = null;
  }
}

export const TOPICS = {
  PAYOUT_CREATED: "payout.created",
  PAYOUT_COMPLETED: "payout.completed",
  PAYOUT_FAILED: "payout.failed",
};
